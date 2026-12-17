import { Registry, EventBus } from '@ucd-lib/cork-app-utils';

/**
 * @class QueryStringController
 * @description Lit controller that keeps a typed copy of the URL's query string, e.g. for a search page's filters, paging
 * and sort. Elements read and change the copy, and each change is written back to the URL, which emits app-state-update.
 *
 * The URL is the source of truth. The copy, in the query property, syncs from it on every app-state-update location change. 
 *
 * Query values are strings, unless the key has a type in opts.types:
 * - 'array': comma-separated in the URL, e.g. ?subjects=fiction,humor is ['fiction', 'humor'].
 * - 'boolean': true when present, unless it's 'false'. Only written to the URL when true.
 * - 'number': parsed with Number, or null when missing or not a number.
 *
 * Changes are written to the URL together: changes made in the same block of code become one URL change and one
 * app-state-update, a microtask later. Every change also goes back to page 1, except changing the page itself.
 * Both can be turned off per change with noReflect and noResetPage.
 *
 * Set app-wide defaults once with setDefaults(). Each option given to a controller overrides them.
 * @param {LitElement} host - 'this' from a Lit element.
 * @param {Object} opts - Options.
 * @param {Object} opts.types - Types for query keys, as { key: 'array'|'boolean'|'number' }. Merged over the app-wide types.
 * @param {Number} opts.perPage - The page size when the URL doesn't give one. Default: the app-wide default, 20 unless changed.
 * @param {Object} opts.keys - Names of the query keys with special handling: { page, perPage, sort }. Merged over the app-wide
 * keys, which are 'page', 'perPage' and 'sort' unless changed.
 * @property {Object} query - The query, typed: each key in opts.types, plus any other key in the URL. Synced from the URL on
 * each location change. Read it, but change it with the methods, so changes are written to the URL.
 * @example <caption>A search page</caption>
 * import { LitElement, html } from 'lit';
 * import { Mixin, LitCorkUtils } from '@ucd-lib/cork-app-utils';
 * import { AppComponentController, QueryStringController } from '@ucd-lib/cork-app-state/controllers';
 *
 * export default class BookSearch extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   constructor() {
 *     super();
 *     this.ctl = {
 *       appComponent: new AppComponentController(this),
 *       qs: new QueryStringController(this, {
 *         types: { subjects: 'array', available: 'boolean', year: 'number' }
 *       })
 *     };
 *     this._injectModel('AppStateModel', 'BookModel');
 *   }
 *
 *   // e.g. /search?q=jeeves&subjects=fiction,humor&available=true
 *   async _onAppStateUpdate(e) {
 *     if ( !this.ctl.appComponent.isOnActivePage ) return;
 *     // the query is synced from the new location
 *     await this.ctl.qs.updateComplete;
 *     this.BookModel.search(this.ctl.qs.getQuery());
 *   }
 *
 *   render() {
 *     return html`
 *       <input
 *         type="search"
 *         aria-label="Search books"
 *         .value=${this.ctl.qs.query.q || ''}
 *         @change=${e => this.ctl.qs.setParam('q', e.target.value)}>
 *       <label>
 *         <input type="checkbox" .checked=${this.ctl.qs.query.available} @change=${e => this.ctl.qs.setParam('available', e.target.checked)}>
 *         Available now
 *       </label>
 *       <fieldset>
 *         <legend>Subjects</legend>
 *         ${['fiction', 'humor', 'satire'].map(subject => html`
 *           <label>
 *             <input
 *               type="checkbox"
 *               .checked=${this.ctl.qs.query.subjects.includes(subject)}
 *               @change=${e => this._onSubjectChange(subject, e.target.checked)}>
 *             ${subject}
 *           </label>
 *         `)}
 *       </fieldset>
 *     `;
 *   }
 *
 *   // subjects is an array type, so it's always an array, even when the URL has none
 *   _onSubjectChange(subject, checked) {
 *     if ( checked ) this.ctl.qs.addArrayValue('subjects', subject);
 *     else this.ctl.qs.removeArrayValue('subjects', subject);
 *   }
 * }
 *
 * // services/BookService.js: the model's search(query) passes the query here, and request()'s qs option writes it into
 * // the request URL, e.g. /api/books?q=jeeves&subjects=fiction%2Chumor&available=true
 * import { BaseService, digest } from '@ucd-lib/cork-app-utils';
 *
 * class BookService extends BaseService {
 *
 *   async search(query={}) {
 *     const id = await digest(query);
 *     const store = this.store.data.search;
 *
 *     await this.checkRequesting(
 *       id, store,
 *       () => this.request({
 *         url: '/api/books',
 *         // getQuery()'s plain object: array values are already comma-joined, as qs needs
 *         qs: query,
 *         checkCached: () => store.get(id),
 *         onUpdate: resp => this.store.set({ ...resp, id }, store)
 *       })
 *     );
 *
 *     return store.get(id);
 *   }
 * }
 *
 * @example <caption>Array values</caption>
 * // ?subjects=fiction,humor
 * this.ctl.qs.addArrayValue('subjects', 'satire');                    // fiction,humor,satire
 * this.ctl.qs.addArrayValue('subjects', 'comedy', { position: 0 });   // comedy,fiction,humor,satire
 * this.ctl.qs.moveArrayValue('subjects', 'humor', -1);                // comedy,humor,fiction,satire
 * this.ctl.qs.setArrayValue('subjects', 0, 'farce');                  // farce,humor,fiction,satire
 * this.ctl.qs.removeArrayValue('subjects', 'fiction');                // farce,humor,satire
 * this.ctl.qs.removeArrayValue('subjects', { position: 0 });          // humor,satire
 * this.ctl.qs.setParam('subjects', ['humor']);                        // humor
 * this.ctl.qs.deleteParam('subjects');                                // (none)
 *
 * @example <caption>Several changes at once, automatically batched, and reflected once</caption>
 * // one URL change and one app-state-update, on page 1
 * this.ctl.qs.setParam('q', 'jeeves');
 * this.ctl.qs.addArrayValue('subjects', 'humor');
 * this.ctl.qs.setSort('-year');
 *
 * @example <caption>A filter form with an Apply button</caption>
 * // changes wait in the query until Apply, which writes them all to the URL
 * _onYearInput(e) {
 *   this.ctl.qs.setParam('year', e.target.value, { noReflect: true });
 * }
 *
 * _onApplyClick() {
 *   this.ctl.qs.setLocation();
 * }
 *
 * @example <caption>Paging with cork-pager</caption>
 * // in the search results' template. this.total comes from the search response
 * html`
 *   <cork-pager
 *     current-page=${this.ctl.qs.page}
 *     max-page=${this.ctl.qs.maxPage(this.total)}
 *     @cork-pager-item-click=${e => this.ctl.qs.setPage(e.detail.page)}>
 *   </cork-pager>
 * `
 *
 * // and the request, e.g. in the model or service
 * const offset = this.ctl.qs.pageOffset;    // ?page=3 with 20 per page is 40
 * const limit = this.ctl.qs.pageSize;       // ?perPage=50 is 50, or the default
 *
 * @example <caption>Sorting</caption>
 * // ?sort=+title
 * this.ctl.qs.addSortField('year', true);   // ?sort=+title,-year
 * this.ctl.qs.removeSortField('title');     // ?sort=-year
 * this.ctl.qs.setSort('+author');           // ?sort=+author
 * this.ctl.qs.sort;                         // [{ field: 'author', isDesc: false }]
 *
 * @example <caption>App-wide defaults</caption>
 * // once, where the app starts
 * import { QueryStringController } from '@ucd-lib/cork-app-state/controllers';
 *
 * QueryStringController.setDefaults({
 *   perPage: 25,
 *   // every controller treats tags as an array, unless its own types say otherwise
 *   types: { tags: 'array' },
 *   // the app's URLs look like ?p=2&limit=50&order=-year
 *   keys: { page: 'p', perPage: 'limit', sort: 'order' }
 * });
 *
 * @example <caption>Another array format for an API</caption>
 * // cork-app-state only supports one value per key in the URL: a repeated key keeps only its last value.
 * // So the URL always uses ?subjects=fiction,humor, and arrayFormat only changes the output, e.g. for an API that
 * // wants subjects=fiction&subjects=humor
 * const params = this.ctl.qs.getQuery({ asURLSearchParams: true, arrayFormat: 'repeat' });
 * fetch(`/api/books?${params}`);
 */
export default class QueryStringController {

  /**
   * @description Sets app-wide defaults, used by every controller unless its own options say otherwise. Controllers read
   * them when they need them, so it can be called before or after elements are created, though before the first page is
   * shown is best. Options left out are kept as they are, and types and keys are added to, not replaced.
   * @param {Object} opts - Defaults.
   * @param {Object} opts.types - Types for query keys, as { key: 'array'|'boolean'|'number' }.
   * @param {Number} opts.perPage - The page size when the URL doesn't give one. Default: 20
   * @param {Object} opts.keys - Names of the query keys with special handling: { page, perPage, sort }.
   * Default: { page: 'page', perPage: 'perPage', sort: 'sort' }
   * @example
   * QueryStringController.setDefaults({ perPage: 25, types: { tags: 'array' }, keys: { page: 'p' } });
   */
  static setDefaults(opts={}){
    const defaults = QueryStringController.defaults;
    if ( opts.types ) defaults.types = { ...defaults.types, ...opts.types };
    if ( opts.perPage ) defaults.perPage = opts.perPage;
    if ( opts.keys ) defaults.keys = { ...defaults.keys, ...opts.keys };
  }

  constructor(host, opts={}){
    this.host = host;
    this.opts = opts;

    // the location object the query was last synced from, to tell when it's out of date
    this._syncedLocation = undefined;
    this._reflectScheduled = false;
    this.query = this._parse({});

    this._onAppStateUpdate = this._onAppStateUpdate.bind(this);
    host.addController(this);
  }

  /**
   * @description The types for query keys: the app-wide types, with opts.types over them.
   * @returns {Object} { key: 'array'|'boolean'|'number' }
   */
  get types(){
    return { ...QueryStringController.defaults.types, ...(this.opts.types || {}) };
  }

  /**
   * @description Sets this controller's types (opts.types), e.g. once an element knows which filters it has, and re-reads the
   * current URL with them. The app-wide types still apply underneath.
   * @param {Object} types - { key: 'array'|'boolean'|'number' }
   * @example
   * this.ctl.qs.types = { subjects: 'array', year: 'number' };
   */
  set types(types){
    this._setOpt('types', types, { resync: true });
  }

  /**
   * @description The page size when the URL doesn't give one: opts.perPage, or the app-wide default.
   * @returns {Number}
   */
  get perPage(){
    return this.opts.perPage || QueryStringController.defaults.perPage;
  }

  /**
   * @description Sets this controller's page size (opts.perPage), used when the URL doesn't give one, and re-renders the host.
   * @param {Number} perPage - Items per page.
   */
  set perPage(perPage){
    this._setOpt('perPage', perPage);
  }

  /**
   * @description The names of the query keys with special handling: the app-wide keys, with opts.keys over them.
   * @returns {Object} { page, perPage, sort }
   */
  get keys(){
    return { ...QueryStringController.defaults.keys, ...(this.opts.keys || {}) };
  }

  /**
   * @description Sets this controller's special key names (opts.keys), and re-reads the current URL with them. The app-wide
   * names still apply to any key not given.
   * @param {Object} keys - { page, perPage, sort }
   */
  set keys(keys){
    this._setOpt('keys', keys, { resync: true });
  }

  /**
   * @description Sets one of the controller's options, without changing the object passed to the constructor, then re-reads the
   * current URL (if asked, and the app has a location yet) or re-renders the host.
   * @param {String} name - The option: 'types', 'perPage' or 'keys'.
   * @param {*} value - Its new value.
   * @param {Object} opts - Options.
   * @param {Boolean} opts.resync - Re-read the query from the current location, since the option changes how it's parsed.
   */
  _setOpt(name, value, opts={}){
    this.opts = { ...this.opts, [name]: value };
    if ( opts.resync && this.AppStateModel?.store?.data?.location ) {
      this.syncState();
    } else {
      this.host.requestUpdate();
    }
  }

  /**
   * @description The app's AppStateModel, from cork-app-utils' registry. Looked up each time, so it's found even if it's
   * registered after the host is constructed.
   * @returns {Object|null} The model, or null if none is registered.
   */
  get AppStateModel(){
    return Registry.models.AppStateModel || null;
  }

  /**
   * @description Resolves once the query is synced from the current location. Await it in an app-state-update handler before
   * reading the query: it syncs first if the controller hasn't yet, whatever order the handlers run in.
   * @returns {Promise<void>}
   * @example
   * async _onAppStateUpdate(e) {
   *   await this.ctl.qs.updateComplete;
   *   this.BookModel.search(this.ctl.qs.getQuery());
   * }
   */
  get updateComplete(){
    const location = this.AppStateModel?.store?.data?.location;
    if ( location && location !== this._syncedLocation ) this.syncState();
    return Promise.resolve();
  }

  /**
   * @description The query as it is in the URL, without changes that haven't been written to it yet (see noReflect).
   * @returns {Object} The typed query.
   */
  get urlQuery(){
    return this._parse(this.AppStateModel?.store?.data?.location?.query || {});
  }

  /**
   * @description The current page, from the page key. 1 if there isn't one.
   * @returns {Number}
   */
  get page(){
    return this.query[this.keys.page] || 1;
  }

  /**
   * @description The page size: the URL's, from the perPage key, or the perPage option.
   * @returns {Number}
   */
  get pageSize(){
    return this.query[this.keys.perPage] || this.perPage;
  }

  /**
   * @description The number of items before the current page, e.g. for a request's offset.
   * @returns {Number}
   */
  get pageOffset(){
    return (this.page - 1) * this.pageSize;
  }

  /**
   * @description The number of pages for a number of items, at the current page size.
   * @param {Number|Array} totalItems - The number of items, or the items.
   * @returns {Number}
   */
  maxPage(totalItems){
    if ( Array.isArray(totalItems) ) totalItems = totalItems.length;
    return Math.ceil((totalItems || 0) / this.pageSize);
  }

  /**
   * @description Sets a query key's value, converted to the key's type: for an array key, a single value becomes a one-value
   * array; for a number key, e.g. '1934' becomes 1934, and anything else null.
   * @param {String} key - The query key.
   * @param {*} value - The value. An empty string, null or undefined leaves the key out of the URL.
   * @param {Object} opts - Options.
   * @param {Boolean} opts.noReflect - Doesn't write the change to the URL. setLocation() writes it later.
   * @param {Boolean} opts.noResetPage - Stays on the current page, instead of going back to page 1.
   * @example
   * this.ctl.qs.setParam('q', 'Right Ho, Jeeves');
   */
  setParam(key, value, opts={}){
    const type = this.types[key];
    if ( type === 'array' && !Array.isArray(value) ) {
      value = value === '' || value === null || value === undefined ? [] : [value];
    } else if ( type === 'number' || key === this.keys.page || key === this.keys.perPage ) {
      // e.g. an input's '1934'
      const number = value === '' || value === null || value === undefined ? NaN : Number(value);
      value = isNaN(number) ? null : number;
    } else if ( type === 'boolean' ) {
      value = !!value;
    }
    this.query[key] = value;
    this._changed(key, opts);
  }

  /**
   * @description Removes a query key. An array key becomes an empty array.
   * @param {String} key - The query key.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.deleteParam('year');
   */
  deleteParam(key, opts={}){
    if ( this.types[key] === 'array' ) {
      this.query[key] = [];
    } else {
      delete this.query[key];
    }
    this._changed(key, opts);
  }

  /**
   * @description Adds a value to an array key, at the end or at a position.
   * @param {String} key - The query key.
   * @param {String} value - The value.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam, and:
   * @param {Number} opts.position - The index to insert it at. Default: the end.
   * @example
   * this.ctl.qs.addArrayValue('subjects', 'humor');
   */
  addArrayValue(key, value, opts={}){
    const arr = this._array(key);
    if ( opts.position !== undefined ) {
      arr.splice(opts.position, 0, value);
    } else {
      arr.push(value);
    }
    this._changed(key, opts);
  }

  /**
   * @description Replaces the value at a position in an array key.
   * @param {String} key - The query key.
   * @param {Number} position - The index.
   * @param {String} value - The new value.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.setArrayValue('subjects', 0, 'farce');
   */
  setArrayValue(key, position, value, opts={}){
    const arr = this._array(key);
    if ( position < 0 || position >= arr.length ) return;
    arr[position] = value;
    this._changed(key, opts);
  }

  /**
   * @description Moves a value in an array key, e.g. up or down a list. Does nothing if the value isn't there, or can't move.
   * @param {String} key - The query key.
   * @param {String} value - The value to move.
   * @param {Number} offset - How far to move it: -1 for one place earlier, 1 for one place later. Stops at either end.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.moveArrayValue('subjects', 'humor', -1);
   */
  moveArrayValue(key, value, offset, opts={}){
    const arr = this._array(key);
    const from = arr.indexOf(value);
    if ( from === -1 ) return;
    const to = Math.min(Math.max(from + offset, 0), arr.length - 1);
    if ( to === from ) return;
    arr.splice(from, 1);
    arr.splice(to, 0, value);
    this._changed(key, opts);
  }

  /**
   * @description Removes a value from an array key: every copy of a value, or the value at a position. Does nothing if there's
   * nothing to remove.
   * @param {String} key - The query key.
   * @param {String|Object} value - The value, or { position } for the value at an index.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.removeArrayValue('subjects', 'fiction');
   * this.ctl.qs.removeArrayValue('subjects', { position: 0 });
   */
  removeArrayValue(key, value, opts={}){
    const arr = this._array(key);
    const length = arr.length;
    if ( value && typeof value === 'object' ) {
      if ( value.position >= 0 && value.position < length ) arr.splice(value.position, 1);
    } else {
      this.query[key] = arr.filter(v => v !== value);
    }
    if ( this.query[key].length === length ) return;
    this._changed(key, opts);
  }

  /**
   * @description Goes to a page.
   * @param {Number} page - The page, from 1.
   * @param {Object} opts - Options.
   * @param {Boolean} opts.noReflect - Doesn't write the change to the URL. setLocation() writes it later.
   * @example
   * this.ctl.qs.setPage(2);
   */
  setPage(page, opts={}){
    this.setParam(this.keys.page, Number(page) || 1, opts);
  }

  /**
   * @description The sort, from the sort key, e.g. ?sort=+title,-year is
   * [{ field: 'title', isDesc: false }, { field: 'year', isDesc: true }].
   * @returns {Object[]} Each { field, isDesc }.
   */
  get sort(){
    return this.parseSortString(this.query[this.keys.sort]);
  }

  /**
   * @description Sets the sort.
   * @param {Object[]|String} value - Each { field, isDesc }, or a sort string, e.g. '+title,-year'. Anything else clears it.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.setSort([{ field: 'year', isDesc: true }]);
   * this.ctl.qs.setSort('-year');
   */
  setSort(value, opts={}){
    let sort = '';
    if ( Array.isArray(value) ) sort = this.sortToString(value);
    else if ( typeof value === 'string' ) sort = value;
    this.query[this.keys.sort] = sort;
    this._changed(this.keys.sort, opts);
  }

  /**
   * @description Adds a field to the sort, after the others, or changes its direction if it's already there.
   * @param {String} field - The field.
   * @param {Boolean} isDesc - Sorts it in descending order. Default: false
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.addSortField('year', true);
   */
  addSortField(field, isDesc=false, opts={}){
    const sort = this.sort;
    const existing = sort.find(s => s.field === field);
    if ( existing ) {
      existing.isDesc = isDesc;
    } else {
      sort.push({ field, isDesc });
    }
    this.setSort(sort, opts);
  }

  /**
   * @description Removes a field from the sort.
   * @param {String} field - The field.
   * @param {Object} opts - Options: noReflect and noResetPage, as for setParam.
   * @example
   * this.ctl.qs.removeSortField('title');
   */
  removeSortField(field, opts={}){
    this.setSort(this.sort.filter(s => s.field !== field), opts);
  }

  /**
   * @description Parses a sort string: comma-separated fields, each starting with + for ascending (or nothing) or - for
   * descending.
   * @param {String} sortString - e.g. '+title,-year'
   * @returns {Object[]} Each { field, isDesc }.
   */
  parseSortString(sortString=''){
    return (sortString || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(part => ({
        field: part.replace(/^[-+]/, ''),
        isDesc: part.startsWith('-')
      }));
  }

  /**
   * @description Makes a sort string from a sort.
   * @param {Object[]} sortArray - Each { field, isDesc }.
   * @returns {String} e.g. '+title,-year'
   */
  sortToString(sortArray=[]){
    return sortArray
      .map(s => (s.isDesc ? '-' : '+') + s.field)
      .join(',');
  }

  /**
   * @description Gets the query for a URL or a request, leaving out empty values, false booleans, page 1 and the default
   * page size.
   * @param {Object} opts - Options. For older code, true is taken as a plain object (the default), and false as
   * { asURLSearchParams: true }.
   * @param {Boolean} opts.asURLSearchParams - Returns URLSearchParams instead of a plain object, e.g. for a fetch URL.
   * @param {String} opts.arrayFormat - How array values are written: 'comma' (subjects=fiction,humor), 'repeat'
   * (subjects=fiction&subjects=humor) or 'brackets' (subjects[]=fiction&subjects[]=humor). The URL always uses 'comma'.
   * Default: 'comma'
   * @returns {Object|URLSearchParams} The query, as a plain object unless asURLSearchParams. In the object, array values are
   * joined for 'comma', and arrays otherwise.
   * @example
   * // e.g. { q: 'jeeves', subjects: 'fiction,humor', page: 2 }
   * this.BookModel.search(this.ctl.qs.getQuery());
   *
   * @example <caption>For a fetch URL</caption>
   * const params = this.ctl.qs.getQuery({ asURLSearchParams: true });
   * fetch(`/api/books?${params}`);
   *
   * @example <caption>For an API with repeated keys</caption>
   * const params = this.ctl.qs.getQuery({ asURLSearchParams: true, arrayFormat: 'repeat' });
   */
  getQuery(opts={}){
    if ( typeof opts === 'boolean' ) opts = { asURLSearchParams: !opts };
    const arrayFormat = opts.arrayFormat || 'comma';
    const types = this.types;
    const keys = this.keys;
    const entries = [];
    const obj = {};

    for ( const key of Object.keys(this.query) ) {
      const value = this.query[key];
      if ( key === keys.page ) {
        if ( value && value !== 1 ) { entries.push([key, String(value)]); obj[key] = value; }
      } else if ( key === keys.perPage ) {
        if ( value && value !== this.perPage ) { entries.push([key, String(value)]); obj[key] = value; }
      } else if ( types[key] === 'array' || Array.isArray(value) ) {
        const values = (Array.isArray(value) ? value : [value]).filter(v => v !== '' && v !== null && v !== undefined);
        if ( !values.length ) continue;
        if ( arrayFormat === 'comma' ) {
          entries.push([key, values.join(',')]);
          obj[key] = values.join(',');
        } else {
          const name = arrayFormat === 'brackets' ? `${key}[]` : key;
          values.forEach(v => entries.push([name, String(v)]));
          obj[name] = values;
        }
      } else if ( types[key] === 'boolean' ) {
        if ( value ) { entries.push([key, 'true']); obj[key] = 'true'; }
      } else if ( value !== '' && value !== null && value !== undefined && value !== false && !Number.isNaN(value) ) {
        entries.push([key, String(value)]);
        obj[key] = value;
      }
    }

    return opts.asURLSearchParams ? new URLSearchParams(entries) : obj;
  }

  /**
   * @description Writes the query to the URL, on the current path, which emits app-state-update. Changes do this by
   * themselves, unless given noReflect. Also cancels a write that's waiting to happen.
   * @example
   * this.ctl.qs.setLocation();
   */
  setLocation(){
    this._reflectScheduled = false;
    const model = this.AppStateModel;
    if ( !model ) return;
    const pathname = model.store?.data?.location?.pathname || window.location.pathname;
    // commas are fine in a query string, and easier to read than %2C
    const qs = this.getQuery({ asURLSearchParams: true }).toString().replace(/%2C/gi, ',');
    model.setLocation(`${pathname}${qs ? '?' + qs : ''}`);
  }

  /**
   * @description Syncs the query from a location, and re-renders the host if it changed.
   * @param {Object} e - The app state, e.g. from app-state-update. Default: the current app state.
   * @returns {Object} The query.
   */
  syncState(e){
    if ( !e ) e = this.AppStateModel?.store?.data;
    const location = e?.location;
    const query = this._parse(location?.query || {});
    this._syncedLocation = location;
    if ( !QueryStringController._isSameQuery(query, this.query) ) {
      this.query = query;
      this.host.requestUpdate();
    }
    return this.query;
  }

  /**
   * @description Checks whether two typed queries have the same keys and values, comparing arrays by their values.
   * @param {Object} a - A query.
   * @param {Object} b - Another query.
   * @returns {Boolean}
   */
  static _isSameQuery(a={}, b={}){
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for ( const key of keys ) {
      const x = a[key], y = b[key];
      if ( Array.isArray(x) && Array.isArray(y) ) {
        if ( x.length !== y.length || x.some((v, i) => v !== y[i]) ) return false;
      } else if ( x !== y ) {
        return false;
      }
    }
    return true;
  }

  /**
   * @description Makes a typed query from a location's query: each typed key, empty unless given, plus every key given.
   * @param {Object} locationQuery - The location's query, as { key: 'string value' }.
   * @returns {Object} The typed query.
   */
  _parse(locationQuery={}){
    const types = this.types;
    const keys = this.keys;
    const query = {};

    for ( const key of Object.keys(types) ) {
      if ( types[key] === 'array' ) query[key] = [];
      else if ( types[key] === 'boolean' ) query[key] = false;
      else if ( types[key] === 'number' ) query[key] = null;
      else query[key] = '';
    }

    for ( const key of Object.keys(locationQuery) ) {
      const value = locationQuery[key];
      if ( key === keys.page ) {
        const page = parseInt(value);
        query[key] = isNaN(page) || page < 1 ? 1 : page;
      } else if ( key === keys.perPage ) {
        const perPage = parseInt(value);
        query[key] = isNaN(perPage) || perPage < 1 ? this.perPage : perPage;
      } else if ( types[key] === 'array' ) {
        query[key] = value ? value.split(',').filter(v => v !== '') : [];
      } else if ( types[key] === 'boolean' ) {
        query[key] = value !== 'false';
      } else if ( types[key] === 'number' ) {
        const number = value === '' ? NaN : Number(value);
        query[key] = isNaN(number) ? null : number;
      } else {
        query[key] = value;
      }
    }
    return query;
  }

  /**
   * @description Gets an array key's array, making one if the key isn't an array yet.
   * @param {String} key - The query key.
   * @returns {Array}
   */
  _array(key){
    const value = this.query[key];
    if ( !Array.isArray(value) ) {
      this.query[key] = value === '' || value === null || value === undefined ? [] : [value];
    }
    return this.query[key];
  }

  /**
   * @description After a change: goes back to page 1 (unless the page changed, or noResetPage), re-renders the host, and
   * schedules a write to the URL (unless noReflect).
   * @param {String} key - The query key that changed.
   * @param {Object} opts - The change's options: noReflect and noResetPage.
   */
  _changed(key, opts={}){
    if ( !opts.noResetPage && key !== this.keys.page ) delete this.query[this.keys.page];
    this.host.requestUpdate();
    if ( !opts.noReflect ) this._scheduleReflect();
  }

  /**
   * @description Writes the query to the URL a microtask later, so changes made together are written once.
   */
  _scheduleReflect(){
    if ( this._reflectScheduled ) return;
    this._reflectScheduled = true;
    queueMicrotask(() => {
      // setLocation() may have been called in the meantime, which writes and cancels this
      if ( this._reflectScheduled ) this.setLocation();
    });
  }

  /**
   * @description Called for app-state-update: syncs the query from the new location.
   * @param {Object} e - The app state.
   */
  _onAppStateUpdate(e){
    this.syncState(e);
  }

  /**
   * @description Lit lifecycle method. Listens for app-state-update, and syncs the query, in case the location changed while
   * the host was disconnected.
   */
  hostConnected(){
    EventBus.on('app-state-update', this._onAppStateUpdate);
    this.syncState();
  }

  /**
   * @description Lit lifecycle method. Stops listening for app-state-update.
   */
  hostDisconnected(){
    EventBus.removeListener('app-state-update', this._onAppStateUpdate);
  }
}

// the app-wide defaults (see setDefaults)
QueryStringController.defaults = {
  types: {},
  perPage: 20,
  keys: { page: 'page', perPage: 'perPage', sort: 'sort' }
};
