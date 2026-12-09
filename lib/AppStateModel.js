import {BaseModel} from '@ucd-lib/cork-app-utils';
import globalOnClick from './globalOnClick.js';


/**
 * @class AppStateModel
 * @description The base class for an app's AppStateModel, which handles routing in a single-page app (SPA) and holds
 * app-wide state, such as the current page. Built on cork-app-utils, a peer dependency.
 *
 * Once init() is called with the app's routes, clicks on links to those routes change the URL with the History API,
 * instead of loading a new page. Each change, and each back or forward, sets the app state's location, and the store emits
 * 'app-state-update' with the whole app state. Elements that inject the model handle it with _onAppStateUpdate(e).
 *
 * Extend it, set this.store to an AppStateStore, and export a single instance. It registers itself as 'AppStateModel', so
 * other models and elements get it from cork-app-utils' Registry, and cork-theme's elements follow its location by
 * themselves (see {@link AppStateController}).
 *
 * Links are handled when they're same-origin, and their path is the home route or starts with one of the app's routes. They
 * aren't handled when they open in another tab or frame (target="_blank", _top or _parent), are downloads, are clicked with
 * Ctrl or Cmd, or another click handler called preventDefault().
 *
 * The server must also send the app's page for each of its routes, e.g. with @ucd-lib/spa-router-middleware.
 * @property {Object} store - The app's AppStateStore. Required: set it in the constructor.
 * @property {Object} location - The current location, also in the app state as location:
 * { fullpath, pathname, path, query, hash }. For /book/right-ho-jeeves?format=ebook#reviews, fullpath is the whole
 * string, pathname is '/book/right-ho-jeeves', path is ['book', 'right-ho-jeeves'], query is { format: 'ebook' }, and hash
 * is 'reviews'. Set by init().
 * @example <caption>A model</caption>
 * // models/AppStateModel.js
 * import { AppStateModel } from '@ucd-lib/cork-app-state';
 * import AppStateStore from '../stores/AppStateStore.js';
 *
 * class AppStateModelImpl extends AppStateModel {
 *
 *   constructor() {
 *     super();
 *     this.store = AppStateStore;
 *     this.defaultPage = 'home';
 *   }
 *
 *   // runs for every update, including ones without a location
 *   set(update) {
 *     if ( update.location ) {
 *       // e.g. /book/right-ho-jeeves shows the 'book' page
 *       update.page = update.location.path[0] || this.defaultPage;
 *     }
 *     return super.set(update);
 *   }
 * }
 *
 * const model = new AppStateModelImpl();
 * export default model;
 *
 * @example <caption>A store</caption>
 * // stores/AppStateStore.js
 * import { AppStateStore } from '@ucd-lib/cork-app-state';
 *
 * class AppStateStoreImpl extends AppStateStore {}
 *
 * const store = new AppStateStoreImpl();
 * export default store;
 *
 * @example <caption>Starting it and showing the page, in the app's main element</caption>
 * import { LitElement, html } from 'lit';
 * import { Mixin, LitCorkUtils } from '@ucd-lib/cork-app-utils';
 * import '@ucd-lib/cork-theme/elements/cork-pages';
 *
 * import './models/AppStateModel.js';
 *
 * export default class BookApp extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   static get properties() {
 *     return {
 *       page: { state: true }
 *     };
 *   }
 *
 *   constructor() {
 *     super();
 *     this.page = '';
 *     this._injectModel('AppStateModel');
 *   }
 *
 *   // once the element is connected, so it hears the first app-state-update
 *   firstUpdated() {
 *     // handles links to /, /book/..., /author/... and /about
 *     this.AppStateModel.init(['book', 'author', 'about']);
 *   }
 *
 *   // the page worked out by the model's set()
 *   _onAppStateUpdate(e) {
 *     this.page = e.page;
 *   }
 *
 *   render() {
 *     return html`
 *       <cork-pages selected=${this.page} attr-for-selected="page-id" fallback-selection="not-found">
 *         <book-home page-id="home"></book-home>
 *         <book-detail page-id="book"></book-detail>
 *         <book-author page-id="author"></book-author>
 *         <book-about page-id="about"></book-about>
 *         <book-not-found page-id="not-found"></book-not-found>
 *       </cork-pages>
 *     `;
 *   }
 * }
 *
 * customElements.define('book-app', BookApp);
 *
 * @example <caption>An element that connects after the app has started</caption>
 * // it missed the earlier app-state-update events, so it reads the app state as it is now
 * export default class BookDetail extends Mixin(LitElement).with(LitCorkUtils) {
 *
 *   constructor() {
 *     super();
 *     this._injectModel('AppStateModel');
 *   }
 *
 *   async firstUpdated() {
 *     this._onAppStateUpdate(await this.AppStateModel.get());
 *   }
 *
 *   // e.g. /book/right-ho-jeeves
 *   _onAppStateUpdate(e) {
 *     if ( e.page === 'book' ) this.bookId = e.location.path[1];
 *   }
 * }
 *
 * @example <caption>Your own app state</caption>
 * // any key can be set, and elements get it with the location in _onAppStateUpdate(e)
 * this.AppStateModel.set({ selectedBook: 'right-ho-jeeves' });
 *
 * // or a method on the app's model, which other models and elements call
 * class AppStateModelImpl extends AppStateModel {
 *   setTitle(title) {
 *     document.title = `${title} | UC Davis Library`;
 *     return this.set({ title });
 *   }
 * }
 */
class AppStateModel extends BaseModel {

  /**
   * @description Registers the model as 'AppStateModel'. Subclasses set this.store after calling super().
   */
  constructor() {
    super();
    this.register('AppStateModel');
  }

  /**
   * @description Starts handling the app's links, and back and forward, and sets the first location, which emits
   * 'app-state-update'. Call it once, where the app starts. Does nothing outside a browser.
   * @param {String[]} appRoutes - The first parts of the app's paths, e.g. ['book', 'about'] for /book/... and /about.
   * Default: none, so only links to the home route are handled.
   * @param {Object} opts - Options.
   * @param {String} opts.homeRoute - The app's home path, if it isn't served from /, e.g. '/books'. Links to it are handled, with
   * or without a trailing slash, query or hash. It isn't a prefix for appRoutes, which are still matched from the site root,
   * and location.path still starts with it. Default: '/'
   * @param {Boolean} opts.debug - Logs each history pushState and replaceState to the console.
   * @example
   * AppStateModel.init(['book', 'author', 'about']);
   *
   * @example <caption>An app served from /books</caption>
   * // routes include /books: handles /books, /books/search... and /books/item/...
   * AppStateModel.init(['books/search', 'books/item'], { homeRoute: '/books' });
   *
   * // and location.path starts with 'books': for /books/item/42 it's ['books', 'item', '42'],
   * // so the model's set() works out the page from path[1]
   */
  init(appRoutes, opts={}) {
    if( typeof window === 'undefined' ) return;

    // inspect global dom clicks and hijack if it's a link to a know app path
    globalOnClick({
      appRoutes,
      homeRoute: opts.homeRoute,
      debug: opts.debug,
      callback : e => {
        // the iron-location element sets history state with no info. lame.
        // let's override that.
        this._replaceHistoryState();
        this._onLocationChange()
      }
    });

    this._setLocationObject();
    let location = this._getFullPath();
    window.history.replaceState({location: this.location}, null, location);
    this._onLocationChange();

    window.addEventListener('popstate', e => {
      if( e.state ) {
        this.location = e.state.location;

      // if no state, assume it is the original history entry
      } else {
        this._setLocationObject();
      }

      this._onLocationChange()
    });
  }

  /**
   * @description Sets this.location from the window's URL, and saves it in the current history entry, so back and forward
   * can restore it.
   * @param {String} fullpath - The path, query and hash. Default: the window's.
   */
  _replaceHistoryState(fullpath) {
    this._setLocationObject(fullpath);
    window.history.replaceState({location: this.location}, null, this.location.fullpath);
  }

  /**
   * @description Goes to a location in the app, adding a history entry and emitting 'app-state-update'. Use it instead
   * of setting window.location, which loads a new page. Does nothing if it's already the current location.
   * @param {String|Object} location - The path, with any query and hash, e.g. '/book/right-ho-jeeves?format=ebook'. Or
   * an object: { path, qs, hash }, where qs is the query as { key: value }, encoded for you, and hash has no #.
   * @example
   * this.AppStateModel.setLocation('/book/right-ho-jeeves');
   *
   * @example <caption>With a query</caption>
   * // goes to /search?q=Right%20Ho%2C%20Jeeves&page=2#results
   * this.AppStateModel.setLocation({
   *   path: '/search',
   *   qs: { q: 'Right Ho, Jeeves', page: 2 },
   *   hash: 'results'
   * });
   */
  setLocation(location) {
    if( typeof location === 'object' ) {
      let p = location.path;
      if( location.qs ) {
        let tmp = [];
        for( let key in location.qs ) {
          tmp.push(encodeURIComponent(key)+'='+encodeURIComponent(location.qs[key]));
        }
        p += '?'+tmp.join('&');
      }
      if( location.hash ) p += '#'+location.hash;
      location = p;
    }

    if( window.history.state &&
        window.history.state.location &&
        window.history.state.location.fullpath === location )  {
      return;
    }

    // set state without hash info, this will update window location object,
    // then we parse, then we replace state
    window.history.pushState({}, null, location);

    // finalize state object, send update event
    this._replaceHistoryState(location);

    this._onLocationChange();
  }

  /**
   * @description Sets this.location from the window's URL (see the location property).
   * @param {String} fullpath - The fullpath to use. Default: the window's path, query and hash.
   * @returns {Object} The location.
   */
  _setLocationObject(fullpath) {
    let query = new URLSearchParams(window.location.search);
    query = Object.fromEntries(query.entries());

    this.location = {
      fullpath : fullpath || this._getFullPath(),
      pathname : window.location.pathname.replace(/^\/+/, '/'),
      path : window.location.pathname.replace(/(^\/+|\/+$)/g, '').split('/'),
      query,
      hash : window.location.hash.replace(/^#/, '')
    };
    return this.location;
  }

  /**
   * @description Gets the window's path, query and hash, without its origin.
   * @returns {String} e.g. '/book/right-ho-jeeves?format=ebook#reviews'
   */
  _getFullPath() {
    return window.location.href.replace(window.location.origin, '').replace(/^\/+/, '/');
  }

  /**
   * @description Sets the app state's location to this.location, which emits 'app-state-update'.
   */
  _onLocationChange() {
    this.set({
      location : this.location
    });
  }

  /**
   * @description Gets the app state.
   * @returns {Promise<Object>} The app state: { location, ...whatever else has been set }.
   * @example
   * const { location } = await this.AppStateModel.get();
   */
  async get() {
    return this.store.data;
  }

  /**
   * @description Updates the app state, merging the update's keys into it, and emits 'app-state-update' if anything changed.
   * It's called for every location change, so override it to work out more state from the location, e.g. the page
   * (see the "A model" example).
   * @param {Object} update - The keys to set.
   * @returns {Promise<Object>} The app state, after the update.
   * @example
   * this.AppStateModel.set({ selectedBook: 'right-ho-jeeves' });
   */
  set(update) {
    this.store.set(update);
    return this.get();
  }
}

export default AppStateModel;
