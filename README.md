# Cork App State

Routing and app-wide state for single-page apps (SPAs) at the UC Davis Library, built on [cork-app-utils](https://github.com/ucd-library/cork-app-utils).

Clicks on links to the app's routes change the URL without loading a new page. Each change, including back and forward, updates the app state, and elements that inject the `AppStateModel` get an `app-state-update` event with the new location. The app state can also hold anything else app-wide, such as the current page.

<!-- cork-theme:skip -->
## Documentation

The full reference, with examples, is in the [cork-theme docs site](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state). It's generated from the JSDoc in [lib](./lib), so your editor shows the same documentation.
<!-- /cork-theme:skip -->

## Install

```bash
npm install @ucd-lib/cork-app-state
```

It needs [cork-app-utils](https://github.com/ucd-library/cork-app-utils) as a peer dependency, so it uses the app's copy.

## How it works

1. A link to one of the app's routes is clicked, e.g. `<a href="/book/right-ho-jeeves">`.
2. cork-app-state stops the page load, and updates the URL and browser history instead.
3. The app's [AppStateModel](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state/AppStateModel) sets the new location in the app state. Override its `set()` to work out more from it, e.g. the page.
4. The [AppStateStore](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state/AppStateStore) emits `app-state-update` with the whole app state, and elements show the new page.

To change the location from code, use `AppStateModel.setLocation('/book/right-ho-jeeves')` rather than setting `window.location`.

The server must send the app's page for each route too, e.g. with [spa-router-middleware](https://github.com/UCDavisLibrary/spa-router-middleware).

## Setup

Extend the model and the store, and export one instance of each:

```js
// models/AppStateModel.js
import { AppStateModel } from '@ucd-lib/cork-app-state';
import AppStateStore from '../stores/AppStateStore.js';

class AppStateModelImpl extends AppStateModel {

  constructor() {
    super();
    this.store = AppStateStore;
  }

  set(update) {
    // e.g. /book/right-ho-jeeves shows the 'book' page
    if ( update.location ) update.page = update.location.path[0] || 'home';
    return super.set(update);
  }
}

const model = new AppStateModelImpl();
export default model;
```

```js
// stores/AppStateStore.js
import { AppStateStore } from '@ucd-lib/cork-app-state';

class AppStateStoreImpl extends AppStateStore {}

const store = new AppStateStoreImpl();
export default store;
```

Then, in the app's main element, give it the app's routes, and show the page with cork-theme's [cork-pages](https://cork-theme.library.ucdavis.edu/elements/cork-pages):

```js
import { LitElement, html } from 'lit';
import { Mixin, LitCorkUtils } from '@ucd-lib/cork-app-utils';
import '@ucd-lib/cork-theme/elements/cork-pages';

import './models/AppStateModel.js';

export default class BookApp extends Mixin(LitElement)
  .with(LitCorkUtils) {

  static get properties() {
    return {
      page: { state: true }
    };
  }

  constructor() {
    super();
    this.page = '';
    this._injectModel('AppStateModel');
  }

  // once the element is connected, so it hears the first app-state-update
  firstUpdated() {
    // handles links to /, /book/..., /author/... and /about
    this.AppStateModel.init(['book', 'author', 'about']);
  }

  // the page worked out by the model's set()
  _onAppStateUpdate(e) {
    this.page = e.page;
  }

  render() {
    return html`
      <cork-pages selected=${this.page} attr-for-selected="page-id" fallback-selection="not-found">
        <book-home page-id="home"></book-home>
        <book-detail page-id="book"></book-detail>
        <book-author page-id="author"></book-author>
        <book-about page-id="about"></book-about>
        <book-not-found page-id="not-found"></book-not-found>
      </cork-pages>
    `;
  }
}

customElements.define('book-app', BookApp);
```

## Controllers

Lit controllers for elements in the app, from `@ucd-lib/cork-app-state/controllers`.

[AppComponentController](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state/AppComponentController) tells an element whether it's on the active page, so it can determine whether it needs to do work.

```js
import { AppComponentController } from '@ucd-lib/cork-app-state/controllers';

// in book-detail, the page-id="book" page from Setup, or any element inside it
constructor() {
  super();
  this.ctl = { appComponent: new AppComponentController(this) };
  this._injectModel('AppStateModel', 'BookModel');
}

_onAppStateUpdate(e) {
  if ( !this.ctl.appComponent.isOnActivePage ) return;
  this.BookModel.get(e.location.path[1]);
}
```

[QueryStringController](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state/QueryStringController) keeps a typed copy of the URL's query string, e.g. a search page's filters, paging and sort. Changes to it are written back to the URL:

```js
import { AppComponentController, QueryStringController } from '@ucd-lib/cork-app-state/controllers';

constructor() {
  super();
  this.ctl = {
    appComponent: new AppComponentController(this),
    qs: new QueryStringController(this, { types: { subjects: 'array', available: 'boolean' } })
  };
  this._injectModel('AppStateModel', 'BookModel');
}

// e.g. /search?q=jeeves&subjects=fiction,humor&available=true
async _onAppStateUpdate(e) {
  if ( !this.ctl.appComponent.isOnActivePage ) return;
  await this.ctl.qs.updateComplete;
  this.BookModel.search(this.ctl.qs.getQuery());
}

// e.g. from a checkbox: goes to /search?q=jeeves&subjects=fiction,humor,satire&available=true
_onSatireChange(e) {
  if ( e.target.checked ) this.ctl.qs.addArrayValue('subjects', 'satire');
  else this.ctl.qs.removeArrayValue('subjects', 'satire');
}
```

[ScrollController](https://cork-theme.library.ucdavis.edu/extensions/cork-app-state/ScrollController) manages the window's scroll across page changes: a new page starts at the top, and back, forward and reload return to where you were. It needs no setup. A page calls `restore()` once its content has rendered:

```js
import { ScrollController } from '@ucd-lib/cork-app-state/controllers';

constructor() {
  super();
  this.ctl = { scroll: new ScrollController(this) };
  this._injectModel('BookModel');
}

async _onBookGetUpdate(e) {
  if ( e.state !== 'loaded' ) return;
  this.book = e.payload;
  await this.updateComplete;
  this.ctl.scroll.restore();
}
```

## With cork-theme

cork-theme's elements follow the AppStateModel's location by themselves when it's registered, e.g. `cork-header` closes its nav tray on each new page. See [Cork App Utils with cork-theme](https://cork-theme.library.ucdavis.edu/extensions/cork-app-utils).

<!-- cork-theme:skip -->
## Local Development

### Cork Theme Integration

cork-theme documents this package on its docs site, from the JSDoc in [lib](./lib) and the `corkTheme` field in [package.json](./package.json). So give anything public full JSDoc with examples, and add a file to the `!` exclusions in `corkTheme` if it isn't public.

To see your changes in cork-theme's docs site before releasing, link this checkout into cork-theme's dev environment: see [Developing an extension locally](https://github.com/ucd-library/cork-theme#developing-an-extension-locally).
<!-- /cork-theme:skip -->
