// Boot, the top bar and the hash router (spec 3.1, 3.2).
//
// Exports
//   replaceRoute(hash)    change the address to `hash` (such as '#thought-12') with replaceState and tell the
//                         router its new key, without a reload or a view change. The thought page uses it after
//                         the first save of a new thought.
//   setPageTitle(title)   set the document title to "<title> · <app name>" (D5); pass null for the app name
//                         alone. The router sets a default for each route; a view calls this once it knows more
//                         (the thought page, with the thought's name). It resets on every route change.
//
// The view contract: a view is a function render(main, params) that fills <main id="main"> and returns
//   { destroy(), beforeLeave?() }. The router calls destroy() before building the next view. beforeLeave()
//   may return (a promise of) false to veto leaving; the address is then put back.
//   Routes: ''/'#'/unknown -> renderHome(main); '#numbers' -> renderNumbers(main);
//           '#thought-<id>' -> renderThought(main, { id, symbol: null });
//           '#new' / '#new-<symbol>' -> renderThought(main, { id: null, symbol: id or null }).
// The route changes also flush a waiting deferred delete, restart the page-enter animation and scroll to the top.

import { api } from './api.js';
import { state, subscribe, setState, loadAll } from './store.js';
import { h, s, longDate, shortDate } from './util.js';
import { icons } from './icons.js';
import { showError, flushDeletes } from './ui.js';
import { openAllThoughts, openSettings } from './dialogs.js';
import { symbolById } from '../../shared/symbols.js';
import { renderHome } from './views/home.js';
import { renderThought } from './views/thought.js';
import { renderNumbers } from './views/numbers.js';

const main = document.getElementById('main');
const topBar = document.getElementById('topbar');

// ---- routes -----------------------------------------------------------------------------------

function parseHash(hash) {
  const thought = hash.match(/^#thought-(\d+)$/);
  if (thought) {
    const id = Number(thought[1]);
    return { key: `thought-${id}`, title: 'Thought', render: (el) => renderThought(el, { id, symbol: null }) };
  }
  const fresh = hash.match(/^#new(?:-([a-z]+))?$/);
  if (fresh) {
    const symbol = symbolById(fresh[1])?.id ?? null;
    return { key: symbol ? `new-${symbol}` : 'new', title: 'New thought', render: (el) => renderThought(el, { id: null, symbol }) };
  }
  if (hash === '#numbers') return { key: 'numbers', title: 'Your numbers', render: renderNumbers };
  return { key: 'home', title: null, render: renderHome };
}

const hashFor = (key) => (key === 'home' ? `${location.pathname}${location.search}` : `#${key}`);

// ---- document title ---------------------------------------------------------------------------

let pageTitle = null;
const appName = () => state.settings.appName || 'Inward';

function updateTitle() {
  document.title = pageTitle ? `${pageTitle} · ${appName()}` : appName();
}

export function setPageTitle(title) {
  pageTitle = title;
  updateTitle();
}

// ---- top bar ----------------------------------------------------------------------------------

function brandMark() {
  return s('svg', { class: 'brand-mark', viewBox: '0 0 32 32', width: 26, height: 26, 'aria-hidden': 'true' },
    s('circle', { cx: 16, cy: 16, r: 11, class: 'brand-ring' }),
    s('g', { class: 'brand-orbit' }, s('circle', { cx: 16, cy: 5, r: 3.2, class: 'brand-dot' })),
    s('circle', { cx: 16, cy: 16, r: 2.6, class: 'brand-seed' }),
  );
}

// The buttons and the demo flag are built once and never replaced, so focus on them survives; only the
// left part is rebuilt on a route change, and the app name and the flag are updated in place.
const demoFlag = h('p', { class: 'demo-flag' }, 'Demo: changes stay in this browser');
const actions = h('nav', { class: 'top-actions', 'aria-label': 'App' },
  h('button', { class: 'btn ghost small', type: 'button', 'aria-label': 'All thoughts', onclick: openAllThoughts }, icons.list(18), h('span', { class: 'hide-narrow' }, 'All thoughts')),
  h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Settings', title: 'Settings', onclick: openSettings }, icons.gear()),
);
topBar.append(actions);

let topBarLeft = null;
let nameEl = null;

function updateTopBar() {
  nameEl.textContent = appName();
  if (state.mode === 'demo') actions.before(demoFlag);
  else demoFlag.remove();
}

function renderTopBar() {
  const onHome = (currentKey ?? parseHash(location.hash).key) === 'home';
  const now = new Date();
  nameEl = h('span', { class: onHome ? 'brand-name' : null }, appName());
  const left = onHome
    ? h('p', { class: 'today' },
        brandMark(),
        nameEl,
        h('span', { class: 'today-date' }, longDate(now)),
        h('span', { class: 'today-date short' }, shortDate(now)),
      )
    : h('a', { class: 'back-link', href: '#' }, icons.back(), brandMark(), nameEl);
  if (topBarLeft) topBarLeft.replaceWith(left);
  else topBar.prepend(left);
  topBarLeft = left;
  updateTopBar();
}

// The skip link's #main would otherwise reach the router as an unknown hash.
document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
});

// ---- router -----------------------------------------------------------------------------------

let currentKey = null;
let view = null;
let leaving = false;

async function route({ force = false } = {}) {
  let next = parseHash(location.hash);
  if (next.key === currentKey && !force) return;

  if (!force && view?.beforeLeave) {
    if (leaving) return; // a leave question is already open
    leaving = true;
    let mayLeave;
    try {
      mayLeave = await view.beforeLeave();
    } finally {
      leaving = false;
    }
    if (!mayLeave) {
      history.replaceState(null, '', hashFor(currentKey));
      return;
    }
    next = parseHash(location.hash); // the address can change while the question is open
  }

  const firstView = currentKey === null;
  currentKey = next.key;
  flushDeletes();
  view?.destroy?.();
  main.replaceChildren();
  if (!firstView) main.focus({ preventScroll: true });
  setPageTitle(next.title);
  try {
    view = next.render(main);
  } catch (error) {
    view = null;
    main.replaceChildren();
    showError(error);
    if (next.key !== 'home') {
      history.replaceState(null, '', hashFor('home'));
      return route({ force: true });
    }
  }
  main.classList.remove('view-enter');
  void main.offsetWidth; // restart the animation
  main.classList.add('view-enter');
  renderTopBar();
  window.scrollTo(0, 0);
}

export function replaceRoute(hash) {
  history.replaceState(null, '', hash);
  currentKey = parseHash(hash).key;
  renderTopBar();
}

// ---- boot -------------------------------------------------------------------------------------

function showLoadFailure(error) {
  main.replaceChildren(
    h('div', { class: 'missing' },
      h('h1', {}, 'The app can’t load its data'),
      h('p', {}, error.message),
      h('button', { class: 'btn primary', type: 'button', onclick: boot }, 'Try again'),
    ),
  );
}

let booted = false;

async function boot() {
  main.replaceChildren(h('p', { class: 'loading-note' }, 'Loading…'));
  try {
    const health = await api.health();
    setState({ mode: health.mode ?? 'server' });
    await loadAll();
  } catch (error) {
    showError(error);
    showLoadFailure(error);
    return;
  }
  booted = true;
  route({ force: true });
}

window.addEventListener('hashchange', () => booted && route());
subscribe((patch) => {
  if ('settings' in patch || 'mode' in patch) {
    updateTopBar();
    updateTitle();
  }
});

renderTopBar();
boot();
