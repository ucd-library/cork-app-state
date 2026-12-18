import { Registry } from '@ucd-lib/cork-app-utils';

/**
 * @class AppComponentController
 * @description Lit controller that tells an element/component whether it's on the app's active page based on the app state. 
 * Use it in elements inside a page to determine when to do work, such as a request through a cork model. 
 *
 * When the host connects, the controller finds its page: the nearest element with a page-id attribute, starting with the
 * host itself, and walking up through its ancestors. isOnActivePage then compares that page-id with the app state's page, which
 * the app's AppStateModel sets (see its "A model" example).
 *
 * A page inside another page, e.g. tabs that also use page-id, is found first. Give the inner pages a different attribute,
 * or give the controller one with opts.pageAttribute. For an element inside both, e.g. a tab inside a page, use two controllers:
 * see the "Tabs inside a page" example.
 *
 * @param {LitElement} host - 'this' from a Lit element.
 * @param {Object} opts - Options.
 * @param {String} opts.pageAttribute - The attribute that marks a page and holds its id. Default: the app-wide default (see
 * setDefaults), 'page-id' unless changed.
 * @param {String} opts.stateKey - The app state key that holds the active page. Default: the app-wide default (see setDefaults),
 * 'page' unless changed.
 * @property {String} parentPageId - The host's page's id, or null if it isn't in a page. Set when the host connects.
 * @property {HTMLElement} parentPage - The host's page, or null if it isn't in a page. Set when the host connects.
 * @example <caption>Only loading data while the page is showing</caption>
 * import { LitElement } from 'lit';
 * import { Mixin, LitCorkUtils } from '@ucd-lib/cork-app-utils';
 * import { AppComponentController } from '@ucd-lib/cork-app-state/controllers';
 *
 * // in the app's main element, cork-pages shows the active page, by its page-id
 * html`
 *   <cork-pages selected=${this.page} attr-for-selected="page-id">
 *     <book-home page-id="home"></book-home>
 *     <div page-id="book">
 *       <book-detail></book-detail>
 *     </div>
 *   </cork-pages>
 * `
 *
 * // book-detail finds its page, "book", and only loads while it's showing
 * export default class BookDetail extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   constructor() {
 *     super();
 *     this.ctl = { appComponent: new AppComponentController(this) };
 *     this._injectModel('AppStateModel', 'BookModel');
 *   }
 *
 *   // runs on every app state change, including while another page is showing
 *   _onAppStateUpdate(e) {
 *     if ( !this.ctl.appComponent.isOnActivePage ) return;
 *     // e.g. /book/right-ho-jeeves
 *     this.BookModel.get(e.location.path[1]);
 *   }
 * }
 *
 * @example <caption>A page element</caption>
 * // the page itself, e.g. <book-page page-id="book"></book-page>, finds its own page-id
 * export default class BookPage extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   constructor() {
 *     super();
 *     this.ctl = { appComponent: new AppComponentController(this) };
 *     this._injectModel('AppStateModel');
 *   }
 *
 *   _onAppStateUpdate(e) {
 *     if ( !this.ctl.appComponent.isOnActivePage ) return;
 *     document.title = 'Right Ho, Jeeves | UC Davis Library';
 *   }
 * }
 *
 * @example <caption>Other names for the page attribute and state key, for the whole app</caption>
 * // once, where the app starts: pages are <div data-page="...">, and the app's AppStateModel sets the active one as section
 * import { AppComponentController } from '@ucd-lib/cork-app-state/controllers';
 *
 * AppComponentController.setDefaults({ pageAttribute: 'data-page', stateKey: 'section' });
 *
 * @example <caption>Other names for one element</caption>
 * // overrides the app-wide defaults, e.g. for tabs inside a page
 * this.ctl = {
 *   appComponent: new AppComponentController(this, { pageAttribute: 'tab-id', stateKey: 'tab' })
 * };
 *
 * @example <caption>Tabs inside a page: two controllers</caption>
 * // the app's AppStateModel sets both page and tab, e.g. /book/right-ho-jeeves/holdings: 'book' and 'holdings'.
 * // The book page shows its tabs with its own cork-pages: <cork-pages selected=${this.tab} attr-for-selected="tab-id">
 * // A tab's element finds the nearest page-id and the nearest tab-id separately, and loads only while both are showing
 * this.ctl = {
 *   page: new AppComponentController(this),
 *   tab: new AppComponentController(this, { pageAttribute: 'tab-id', stateKey: 'tab' })
 * };
 *
 * async _onAppStateUpdate(e) {
 *   if ( !this.ctl.page.isOnActivePage || !this.ctl.tab.isOnActivePage ) return;
 *   const res = await this.BookModel.getHoldings(e.location.path[1]);
 *   this.holdings = res.state === 'loaded' ? res.payload : [];
 * }
 */
export default class AppComponentController {

  /**
   * @description Sets the app-wide defaults for pageAttribute and stateKey, used by every instance that doesn't set its own.
   * Instances read them when they need them, so it can be called before or after elements are created, but before the
   * first page is shown is best. Keys not given are left as they are.
   * @param {Object} opts - Defaults.
   * @param {String} opts.pageAttribute - The attribute that marks a page and holds its id. Default: 'page-id'
   * @param {String} opts.stateKey - The app state key that holds the active page. Default: 'page'
   * @example
   * AppComponentController.setDefaults({ pageAttribute: 'data-page', stateKey: 'section' });
   */
  static setDefaults(opts={}){
    if ( opts.pageAttribute ) AppComponentController.defaults.pageAttribute = opts.pageAttribute;
    if ( opts.stateKey ) AppComponentController.defaults.stateKey = opts.stateKey;
  }

  constructor(host, opts={}){
    this.host = host;
    this.opts = opts;

    this.parentPageId = null;
    this.parentPage = null;

    host.addController(this);
  }

  /**
   * @description The attribute that marks a page and holds its id: opts.pageAttribute, or the app-wide default.
   * @returns {String}
   */
  get pageAttribute(){
    return this.opts.pageAttribute || AppComponentController.defaults.pageAttribute;
  }

  /**
   * @description The app state key that holds the active page: opts.stateKey, or the app-wide default.
   * @returns {String}
   */
  get stateKey(){
    return this.opts.stateKey || AppComponentController.defaults.stateKey;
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
   * @description Whether the host's page is the app's active page: its page-id matches the app state's page. False if the host
   * isn't in a page, the AppStateModel isn't registered, or the app state has no page yet.
   * @returns {Boolean}
   */
  get isOnActivePage(){
    const activePage = this.AppStateModel?.store?.data?.[this.stateKey];
    if ( !this.parentPageId || !activePage ) return false;
    return activePage === this.parentPageId;
  }

  /**
   * @description Lit lifecycle method. Finds the host's page.
   */
  hostConnected(){
    this._setParentPage();
  }

  /**
   * @description Lit lifecycle method. Forgets the host's page, which is found again if the host reconnects, e.g. somewhere else.
   */
  hostDisconnected(){
    this.parentPageId = null;
    this.parentPage = null;
  }

  /**
   * @description Walks up from the host, through shadow roots, to the nearest element with the page attribute, and sets
   * parentPage and parentPageId.
   * @returns {HTMLElement|null} The page, or null if the host isn't in one.
   */
  _setParentPage(){
    let el = this.host;
    while ( el ) {
      const id = el.getAttribute?.(this.pageAttribute);
      if ( id ) {
        this.parentPageId = id;
        this.parentPage = el;
        return el;
      }
      // the parent element, or the host of the shadow root el is in
      el = el.parentElement || el.parentNode?.host || null;
    }
    this.parentPageId = null;
    this.parentPage = null;
    return null;
  }
}

// the app-wide defaults (see setDefaults)
AppComponentController.defaults = {
  pageAttribute: 'page-id',
  stateKey: 'page'
};
