import { Registry, EventBus } from '@ucd-lib/cork-app-utils';

// where positions are kept between reloads
const STORAGE_KEY = 'cork-app-state-scroll-positions';

/**
 * The shared tracker: records the scroll position of each URL as it's left, and how each page was reached. Started by the
 * first ScrollController, and kept for the app's life, so no element has to own the listeners.
 */
const tracker = {
  started: false,
  // fullpath => scrollY, oldest first
  positions: new Map(),
  // the location the page is on, as AppStateModel set it
  location: null,
  // how the first page was reached: 'load', or 'reload' after a reload or coming back from another site
  firstType: 'load',
  // set by popstate, so the next location change is known to be back or forward
  pendingPop: false,
  // the last location change: { id, type, from, to }
  navigation: null,
  navigationCount: 0
};

/**
 * @description Starts the tracker, once: takes scroll restoration from the browser, loads saved positions, and listens for
 * location changes, back and forward, and the page being left. Does nothing outside a browser.
 */
function startTracker(){
  if ( tracker.started || typeof window === 'undefined' ) return;
  tracker.started = true;

  // the app restores scroll once its pages have rendered, so the browser mustn't do it first
  try {
    window.history.scrollRestoration = 'manual';
  } catch(e) {}

  try {
    const saved = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || '[]');
    if ( Array.isArray(saved) ) tracker.positions = new Map(saved);
  } catch(e) {}

  const entry = window.performance?.getEntriesByType?.('navigation')?.[0];
  if ( entry && ['reload', 'back_forward'].includes(entry.type) ) tracker.firstType = 'reload';

  EventBus.on('app-state-update', e => trackLocation(e?.location));
  window.addEventListener('popstate', () => tracker.pendingPop = true);
  window.addEventListener('pagehide', () => {
    if ( tracker.location?.fullpath ) savePosition(tracker.location.fullpath, window.scrollY);
    persistPositions();
  });

  // the app may have set its first location already
  trackLocation(Registry.models.AppStateModel?.store?.data?.location);
}

/**
 * @description Records a location change: saves the scroll position of the URL being left, and notes how the new one was
 * reached. Ignores the same location again, e.g. an app-state-update that only changed other state.
 * @param {Object} location - The new location, as AppStateModel sets it.
 */
function trackLocation(location){
  if ( !location?.fullpath || location === tracker.location ) return;

  const from = tracker.location;
  // the new page hasn't rendered yet, so this is still the old page's position
  if ( from?.fullpath ) savePosition(from.fullpath, window.scrollY);

  let type = from ? 'push' : tracker.firstType;
  if ( tracker.pendingPop ) type = 'pop';
  tracker.pendingPop = false;

  tracker.location = location;
  tracker.navigation = { id: ++tracker.navigationCount, type, from, to: location };
  persistPositions();
}

/**
 * @description Saves a URL's scroll position, as the newest, dropping the oldest beyond maxEntries.
 * @param {String} fullpath - The URL's path, query and hash.
 * @param {Number} y - The scroll position.
 */
function savePosition(fullpath, y){
  tracker.positions.delete(fullpath);
  tracker.positions.set(fullpath, Math.round(y));
  const max = ScrollController.defaults.maxEntries;
  while ( tracker.positions.size > max ) {
    tracker.positions.delete(tracker.positions.keys().next().value);
  }
}

/**
 * @description Saves the positions to sessionStorage, so they survive a reload. Does nothing if storage isn't available.
 */
function persistPositions(){
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...tracker.positions]));
  } catch(e) {}
}

/**
 * @description Updates the tracker from the app's current location, in case a controller asks before the tracker's own
 * app-state-update listener has run.
 */
function syncTracker(){
  trackLocation(Registry.models.AppStateModel?.store?.data?.location);
}

/**
 * @class ScrollController
 * @description Lit controller for managing the window's scroll position in a cork-app-state SPA. General behavior:
 * - A new page starts at the top
 * - Back, forward and reload return to where you were.
 *
 * Each time the location changes, a global tracker saves the scroll position of the URL being left (by its path,
 * query and hash), and notes how the new page was reached:
 * - 'push': a link, or AppStateModel.setLocation();
 * - 'pop': back or forward;
 * - 'load': the first page, after a normal load;
 * - 'reload': the first page, after a reload, or coming back from another site.
 *
 * It sets history.scrollRestoration to 'manual', since the browser would restore the scroll before the page has rendered,
 * and keeps the positions in sessionStorage, so reloads restore too.
 *
 * Only a page knows when its content has rendered, so a page calls restore() then: after 'pop' or 'reload', it scrolls to
 * the URL's saved position, and otherwise to the top. It acts once per location change, so it's safe to call from a handler
 * that runs more often. When the content comes from several components that each load their own data, the page calls
 * restore({ waitForRequests: true }) instead, which waits until all of cork-app-utils' requests are done.
 *
 * scrollToElement() leaves room for a sticky header: by default, the page's scroll-padding-top, which cork-theme's
 * cork-header sets while it's sticky. So with the standard header it needs no setup.
 * @param {LitElement} host - 'this' from a Lit element.
 * @param {Object} opts - Options.
 * @param {Number} opts.offset - Pixels to leave above an element scrolled to, e.g. for a sticky header. Default: the
 * app-wide default (see setDefaults), or the page's scroll-padding-top.
 * @param {Number} opts.timeout - Milliseconds restore() waits for the page to grow tall enough for a saved position.
 * Default: the app-wide default, 1000 unless changed.
 * @example <caption>A page that restores once its data has rendered</caption>
 * import { LitElement } from 'lit';
 * import { Mixin, LitCorkUtils } from '@ucd-lib/cork-app-utils';
 * import { AppComponentController, ScrollController } from '@ucd-lib/cork-app-state/controllers';
 *
 * export default class BookDetail extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   constructor() {
 *     super();
 *     this.ctl = {
 *       appComponent: new AppComponentController(this),
 *       scroll: new ScrollController(this)
 *     };
 *     this._injectModel('AppStateModel', 'BookModel');
 *   }
 *
 *   _onAppStateUpdate(e) {
 *     if ( !this.ctl.appComponent.isOnActivePage ) return;
 *     this.BookModel.get(e.location.path[1]);
 *   }
 *
 *   async _onBookGetUpdate(e) {
 *     if ( e.state !== 'loaded' || !this.ctl.appComponent.isOnActivePage ) return;
 *     this.book = e.payload;
 *     // wait for the book to render, so the page is tall enough
 *     await this.updateComplete;
 *     // after a link: the top. After back, forward or reload: where you were
 *     this.ctl.scroll.restore();
 *   }
 * }
 *
 * @example <caption>A search page that stays put when a filter changes</caption>
 * async _onBookSearchUpdate(e) {
 *   if ( e.state !== 'loaded' || !this.ctl.appComponent.isOnActivePage ) return;
 *   this.results = e.payload;
 *   await this.updateComplete;
 *
 *   // only the query changed, e.g. a filter: stay where the filters are
 *   const { type, from, to } = this.ctl.scroll.navigation;
 *   if ( type === 'push' && from?.pathname === to.pathname ) return;
 *
 *   this.ctl.scroll.restore();
 * }
 *
 * @example <caption>Scrolling to an element</caption>
 * // after going to another page of results: the top of the results, just below cork-header's sticky bar
 * _onPagerClick(e) {
 *   this.ctl.qs.setPage(e.detail.page);
 *   this.ctl.scroll.scrollToElement(this.renderRoot.querySelector('.results'), { behavior: 'smooth' });
 * }
 *
 * // the host element itself, right at the top of the window
 * this.ctl.scroll.scrollToElement(this, { offset: 0 });
 *
 * @example <caption>In another controller</caption>
 * // a controller that loads a book's text for its host can scroll once the text has rendered. The ScrollController is
 * // added to the same host, so it follows the host's lifecycle. Keep it on the controller, not in the host's this.ctl
 * import { AppComponentController, ScrollController } from '@ucd-lib/cork-app-state/controllers';
 *
 * export default class BookTextController {
 *
 *   constructor(host){
 *     this.host = host;
 *     this.appComponentController = new AppComponentController(host);
 *     this.scrollController = new ScrollController(host);
 *     host.addController(this);
 *   }
 *
 *   // e.g. called on every app-state-update while the page is showing. restore() only scrolls once per location change,
 *   // so other state updates don't move the page
 *   async load(bookId){
 *     this.text = await fetch(`/api/books/${bookId}/text`).then(r => r.text());
 *     this.host.requestUpdate();
 *     await this.host.updateComplete;
 *     this.scrollController.restore();
 *   }
 * }
 *
 * @example <caption>A page whose components load their own data</caption>
 * // the page doesn't need to know what its components load: it waits until every cork request is done, and rendered
 * export default class BookPage extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   constructor() {
 *     super();
 *     this.ctl = {
 *       appComponent: new AppComponentController(this),
 *       scroll: new ScrollController(this)
 *     };
 *     this._injectModel('AppStateModel');
 *   }
 *
 *   _onAppStateUpdate(e) {
 *     if ( !this.ctl.appComponent.isOnActivePage ) return;
 *     // once their requests are done and rendered: the top, or where you were after back, forward or reload
 *     this.ctl.scroll.restore({ waitForRequests: true });
 *   }
 *
 *   // each component fetches its own data on the same app-state-update
 *   render() {
 *     return html`
 *       <book-detail></book-detail>
 *       <book-reviews></book-reviews>
 *       <book-related></book-related>
 *     `;
 *   }
 * }
 *
 * @example <caption>Other helpers</caption>
 * this.ctl.scroll.scrollToTop();
 * this.ctl.scroll.scrollToY(400, { behavior: 'smooth' });
 *
 * // where a URL was left, e.g. for a "Back to your results" link
 * this.ctl.scroll.getPosition('/search?q=jeeves');   // e.g. 1200, or null
 *
 * @example <caption>App-wide defaults</caption>
 * // only for an app with its own sticky header, that doesn't set scroll-padding-top. cork-header needs none
 * import { ScrollController } from '@ucd-lib/cork-app-state/controllers';
 *
 * ScrollController.setDefaults({ offset: 70 });
 */
export default class ScrollController {

  /**
   * @description Sets app-wide defaults, used by every controller unless its own options say otherwise. Options left out are
   * kept as they are.
   * @param {Object} opts - Defaults.
   * @param {Number} opts.offset - Pixels to leave above an element scrolled to. Default: none, so the page's
   * scroll-padding-top is used.
   * @param {Number} opts.timeout - Milliseconds restore() waits for the page to grow tall enough. Default: 1000
   * @param {Number} opts.maxEntries - How many URLs' positions are kept. Default: 50
   * @param {Number} opts.requestTimeout - Milliseconds restore({ waitForRequests: true }) waits for requests at most. Default: 3000
   * @example
   * ScrollController.setDefaults({ offset: 70 });
   */
  static setDefaults(opts={}){
    const defaults = ScrollController.defaults;
    if ( opts.offset !== undefined ) defaults.offset = opts.offset;
    if ( opts.timeout !== undefined ) defaults.timeout = opts.timeout;
    if ( opts.maxEntries !== undefined ) defaults.maxEntries = opts.maxEntries;
    if ( opts.requestTimeout !== undefined ) defaults.requestTimeout = opts.requestTimeout;
  }

  constructor(host, opts={}){
    this.host = host;
    this.opts = opts;
    // the navigation restore() last acted on
    this._restoredNavigationId = 0;
    host.addController(this);
    startTracker();
  }

  /**
   * @description The last location change.
   * @returns {Object|null} { type, from, to }: type is 'push', 'pop', 'load' or 'reload', and from and to are AppStateModel
   * locations. from is null for the first page. Null before the app's first location.
   */
  get navigation(){
    syncTracker();
    const nav = tracker.navigation;
    if ( !nav ) return null;
    return { type: nav.type, from: nav.from, to: nav.to };
  }

  /**
   * @description Gets the saved scroll position of a URL, from when it was last left.
   * @param {String} fullpath - The URL's path, query and hash, e.g. '/search?q=jeeves'.
   * @returns {Number|null} The position, or null if there isn't one.
   */
  getPosition(fullpath){
    return tracker.positions.has(fullpath) ? tracker.positions.get(fullpath) : null;
  }

  /**
   * @description Scrolls for the last location change: after back, forward or reload, to the URL's saved position, and
   * otherwise to the top. Call it once the page's content has rendered. If the page isn't tall enough for the saved position
   * yet, e.g. while images load, it keeps trying until opts.timeout.
   *
   * When a page's content comes from several components that each load their own data, call it from the page with
   * waitForRequests: it waits until cork-app-utils' requests are all done (see RequestTracker), and the data has rendered.
   *
   * It acts once per location change: later calls do nothing until the next one, unless forced. If the location changes
   * again while it's waiting, it gives up.
   * @param {Object} opts - Options.
   * @param {Boolean} opts.waitForRequests - Waits first until no cork-app-utils requests are in flight, then for a frame, so
   * the data has rendered. Needs a cork-app-utils with RequestTracker; without one, it doesn't wait.
   * @param {Number} opts.requestTimeout - Milliseconds to wait for requests at most, e.g. when unrelated ones keep going.
   * Default: the controller's requestTimeout, 3000 unless changed.
   * @param {Boolean} opts.noScrollToTop - Doesn't scroll to the top, when there's no position to restore.
   * @param {Boolean} opts.force - Acts even if it already has for this location change.
   * @param {Number} opts.timeout - Milliseconds to wait for the page to grow tall enough. Default: the controller's timeout.
   * @returns {Promise<Number|null>} Where it scrolled to, or null if it didn't.
   * @example
   * await this.updateComplete;
   * this.ctl.scroll.restore();
   *
   * @example <caption>Once every component's data has loaded</caption>
   * this.ctl.scroll.restore({ waitForRequests: true });
   */
  async restore(opts={}){
    syncTracker();
    const nav = tracker.navigation;
    if ( !nav || typeof window === 'undefined' ) return null;
    if ( !opts.force && this._restoredNavigationId === nav.id ) return null;
    // claimed before any wait, so other calls for this location change do nothing
    this._restoredNavigationId = nav.id;

    if ( opts.waitForRequests ) {
      // read from the shared global, so an older cork-app-utils without it just skips the wait
      const requests = window._corkAppUtils?.RequestTracker;
      if ( requests ) {
        await requests.whenIdle({ timeout: opts.requestTimeout ?? this._option('requestTimeout') });
        // let the components render the data
        await new Promise(resolve => window.requestAnimationFrame(resolve));
      }
      // the location changed while waiting: that page's own restore() handles it
      syncTracker();
      if ( tracker.navigation.id !== nav.id ) return null;
    }

    if ( nav.type === 'pop' || nav.type === 'reload' ) {
      const y = this.getPosition(nav.to.fullpath);
      if ( y !== null ) return this._scrollToSaved(y, opts.timeout ?? this._option('timeout'));
    }
    if ( opts.noScrollToTop ) return null;
    this.scrollToY(0, { behavior: 'instant' });
    return 0;
  }

  /**
   * @description Scrolls to the top of the window.
   * @param {Object} opts - Options.
   * @param {String} opts.behavior - 'auto', 'instant' or 'smooth'. Smooth is instant if the user prefers reduced motion.
   * Default: 'auto', which follows the page's CSS scroll-behavior.
   */
  scrollToTop(opts={}){
    this.scrollToY(0, opts);
  }

  /**
   * @description Scrolls the window to a position.
   * @param {Number} y - The position, in pixels from the top.
   * @param {Object} opts - Options.
   * @param {String} opts.behavior - 'auto', 'instant' or 'smooth', as for scrollToTop.
   */
  scrollToY(y, opts={}){
    if ( typeof window === 'undefined' ) return;
    window.scrollTo({ top: y, left: 0, behavior: this._behavior(opts.behavior) });
  }

  /**
   * @description Scrolls the window so an element is at the top, below any sticky header.
   * @param {HTMLElement} element - The element. Default: the host.
   * @param {Object} opts - Options.
   * @param {Number} opts.offset - Pixels to leave above it. Default: the controller's offset, or the page's
   * scroll-padding-top, which cork-header sets to its sticky bar's height.
   * @param {String} opts.behavior - 'auto', 'instant' or 'smooth', as for scrollToTop.
   * @example
   * this.ctl.scroll.scrollToElement(this.renderRoot.querySelector('.results'));
   */
  scrollToElement(element=this.host, opts={}){
    if ( typeof window === 'undefined' || !element ) return;
    const top = element.getBoundingClientRect().top + window.scrollY - this._offset(opts);
    this.scrollToY(Math.max(top, 0), opts);
  }

  /**
   * @description Gets an option: the controller's own, or the app-wide default.
   * @param {String} name - The option's name.
   * @returns {*}
   */
  _option(name){
    return this.opts[name] ?? ScrollController.defaults[name];
  }

  /**
   * @description The pixels to leave above an element: opts.offset, the controller's or app-wide offset, or the page's
   * scroll-padding-top.
   * @param {Object} opts - scrollToElement()'s options.
   * @returns {Number}
   */
  _offset(opts={}){
    const offset = opts.offset ?? this._option('offset');
    if ( offset !== null && offset !== undefined ) return offset;
    const padding = parseFloat(window.getComputedStyle(document.documentElement).scrollPaddingTop);
    return isNaN(padding) ? 0 : padding;
  }

  /**
   * @description The scroll behavior to use: smooth becomes instant if the user prefers reduced motion.
   * @param {String} behavior - 'auto', 'instant' or 'smooth'.
   * @returns {String}
   */
  _behavior(behavior='auto'){
    if ( behavior === 'smooth' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ) return 'instant';
    return behavior;
  }

  /**
   * @description Scrolls to a saved position, waiting on animation frames, up to a timeout, for the page to be tall enough.
   * @param {Number} y - The position.
   * @param {Number} timeout - Milliseconds to wait.
   * @returns {Promise<Number>} Where it scrolled to.
   */
  _scrollToSaved(y, timeout){
    const start = Date.now();
    return new Promise(resolve => {
      const attempt = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if ( max >= y || Date.now() - start >= timeout ) {
          this.scrollToY(Math.min(y, Math.max(max, 0)), { behavior: 'instant' });
          resolve(window.scrollY);
          return;
        }
        window.requestAnimationFrame(attempt);
      };
      attempt();
    });
  }
}

// the app-wide defaults (see setDefaults)
ScrollController.defaults = {
  offset: null,
  timeout: 1000,
  maxEntries: 50,
  requestTimeout: 3000
};
