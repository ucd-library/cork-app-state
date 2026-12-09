import {BaseStore} from '@ucd-lib/cork-app-utils';

/**
 * @class AppStateStore
 * @description The base class for an app's AppStateStore, which holds the app state for {@link AppStateModel}: its location,
 * and any other keys the app sets. Each change emits 'app-state-update' on cork-app-utils' EventBus, with the whole app
 * state. Elements that inject AppStateModel handle it with _onAppStateUpdate(e).
 *
 * Extend it, export a single instance, and set it as the model's store.
 * @property {Object} data - The app state: { location, ...whatever else has been set }.
 * @property {Object} events - APP_STATE_UPDATE ('app-state-update').
 * @example
 * // stores/AppStateStore.js
 * import { AppStateStore } from '@ucd-lib/cork-app-state';
 *
 * class AppStateStoreImpl extends AppStateStore {}
 *
 * const store = new AppStateStoreImpl();
 * export default store;
 *
 * @example <caption>Listening without an element</caption>
 * import { EventBus } from '@ucd-lib/cork-app-utils';
 *
 * EventBus.on('app-state-update', e => console.log(e.location.pathname));
 */
class AppStateStore extends BaseStore {

  /**
   * @description Starts with an empty location, which AppStateModel's init() sets.
   */
  constructor() {
    super();

    this.data = {
      location : {}
    }

    this.events = {
      APP_STATE_UPDATE : 'app-state-update'
    }
  }

  /**
   * @description Merges keys into the app state, and emits 'app-state-update' with the whole app state, if anything changed. Usually called
   * through AppStateModel's set().
   * @param {Object} state - The keys to set.
   */
  set(state) {
    // compare the merged state, not the update alone, which never matches once the app state has other keys
    const data = Object.assign({}, this.data, state);
    if( !this.stateChanged(this.data, data) ) return;
    this.data = data;
    this.emit(this.events.APP_STATE_UPDATE, this.data);
  }

  /**
   * @description Gets the app state.
   * @returns {Object} The app state.
   */
  get() {
    return this.data;
  }

}

export default AppStateStore;