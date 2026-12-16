// The app's content dialogs.
//
// Exports
//   openAllThoughts()    the All thoughts list (wide dialog): search, sort, "+ New thought".
//   openSettings()       app name, quotes in the ring and your data (wide dialog). Download and erase differ in the demo.
//   openSymbolSheet(id)  the sheet for the symbol with this id (avarice … pride): the thoughts that start on it
//                        or have layers built on it. With nothing built on it, goes straight to #new-<id>.
//   thoughtRow(thought, onOpen?)  an <li> row for a thought summary: its 34 px medallion (or a depth chip when it
//                        has no symbol), name and meta "Pride. 7 layers, 2 insights. Changed Nov 18." Shared by
//                        the symbol sheet and All thoughts. onOpen() runs when the link is followed (close the dialog).

import { h, plural, monthDay } from './util.js';
import { openDialog, confirmDialog, toast, showError, field, deferredDelete, flushDeletes } from './ui.js';
import { icons } from './icons.js';
import { symbolById, SYMBOLS } from '../../shared/symbols.js';
import { medallionIcon } from './symbols.js';
import { state, subscribe, setState, loadAll } from './store.js';
import { api, exportUrl } from './api.js';
import { layersOn } from './tally.js';
import { SORTS, visibleThoughts } from './thought-list.js';

// A form or button handler that may fail: show the error as a toast instead of an unhandled rejection.
const guarded = (handler) => (event) => handler(event).catch(showError);

// ---- All thoughts -------------------------------------------------------------------------------

export function openAllThoughts() {
  const search = h('input', { type: 'search', placeholder: 'Search thoughts', 'aria-label': 'Search thoughts', autocomplete: 'off' });
  const sort = h('select', { 'aria-label': 'Sort thoughts' }, SORTS.map(({ id, label }) => h('option', { value: id }, label)));
  const list = h('ul', { class: 'thought-list' });

  function showThoughts() {
    const shown = visibleThoughts(state.thoughts, search.value, sort.value);
    list.replaceChildren(
      ...(shown.length
        ? shown.map((thought) => thoughtRow(thought, () => dialog.close()))
        : [h('li', { class: 'empty-note' }, state.thoughts.length ? 'No thought matches that search.' : 'No thoughts yet. Start one below.')]),
    );
  }
  search.addEventListener('input', showThoughts);
  sort.addEventListener('change', showThoughts);
  showThoughts();

  const dialog = openDialog({
    title: `All thoughts (${state.thoughts.length})`,
    wide: true,
    body: h('div', { class: 'stack-gap' }, h('div', { class: 'list-tools' }, search, sort), list),
    footer: [
      h(
        'button',
        {
          class: 'btn primary',
          type: 'button',
          onclick: () => {
            dialog.close();
            location.hash = 'new';
          },
        },
        icons.plus(16),
        h('span', {}, 'New thought'),
      ),
    ],
  });
  return dialog;
}

// ---- Settings -----------------------------------------------------------------------------------

function appNameForm() {
  const input = h('input', { value: state.settings.appName, maxlength: 40, autocomplete: 'off', 'aria-label': 'App name' });
  return h(
    'form',
    {
      class: 'inline-form',
      onsubmit: guarded(async (event) => {
        event.preventDefault();
        if (!input.value.trim()) return input.focus();
        setState({ settings: await api.settings.update({ appName: input.value }) });
        input.value = state.settings.appName;
        toast('Name saved.');
      }),
    },
    input,
    h('button', { class: 'btn small', type: 'submit' }, 'Save'),
  );
}

function quotesSection() {
  const list = h('ul', { class: 'quote-list' });

  function removeQuote(quote) {
    deferredDelete({
      message: 'Quote removed.',
      remove: () => setState({ quotes: state.quotes.filter((q) => q !== quote) }),
      restore: () => setState({ quotes: [...state.quotes, quote].sort((a, b) => a.id - b.id) }),
      commit: () => api.quotes.remove(quote.id),
    });
  }

  function showQuotes() {
    list.replaceChildren(
      ...(state.quotes.length
        ? state.quotes.map((quote) =>
            h(
              'li',
              {},
              h('span', { class: 'quote-list-text' }, quote.text, quote.author ? h('span', { class: 'quote-list-author' }, quote.author) : null),
              h('button', { class: 'icon-btn quiet', type: 'button', 'aria-label': `Remove quote: ${quote.text}`, onclick: () => removeQuote(quote) }, icons.close(16)),
            ),
          )
        : [h('li', { class: 'empty-note' }, 'No quotes yet.')]),
    );
  }
  showQuotes();

  const text = h('textarea', { rows: 2, maxlength: 400, placeholder: 'A line worth coming back to' });
  const author = h('input', { maxlength: 120, placeholder: 'Who said it (optional)', autocomplete: 'off' });
  const add = h('button', { class: 'btn small', type: 'submit' }, icons.plus(16), h('span', {}, 'Add quote'));
  const form = h(
    'form',
    {
      class: 'form compact',
      onsubmit: guarded(async (event) => {
        event.preventDefault();
        if (!text.value.trim()) return text.focus();
        add.disabled = true; // a double-click would add the quote twice
        try {
          const quote = await api.quotes.create({ text: text.value, author: author.value });
          setState({ quotes: [...state.quotes, quote] });
          text.value = '';
          author.value = '';
        } finally {
          add.disabled = false;
          text.focus(); // disabling the focused button dropped focus to the page
        }
      }),
    },
    field('Add a quote', text),
    field('Author', author),
    add,
  );
  return { el: h('section', {}, h('h3', {}, 'Quotes in the ring'), list, form), showQuotes };
}

export function openSettings() {
  const quotes = quotesSection();
  const unsubscribe = subscribe((patch) => 'quotes' in patch && quotes.showQuotes());

  const erase = h(
    'button',
    {
      class: 'btn ghost danger-text',
      type: 'button',
      onclick: guarded(async () => {
        dialog.close();
        const confirmed = await confirmDialog({
          title: 'Erase all entries?',
          message: 'Every thought, layer, task, plan, book and the history behind your numbers will be deleted. Your app name and quotes stay.',
          confirmLabel: 'Erase everything',
          danger: true,
        });
        if (!confirmed) return;
        await flushDeletes();
        await api.eraseAll();
        await loadAll();
        location.hash = '';
        toast('All entries erased. A clean start.');
      }),
    },
    icons.trash(16),
    h('span', {}, 'Erase all entries'),
  );
  // No download name: the server's Content-Disposition names the file inward-YYYY-MM-DD.json (D5).
  const dataActions =
    state.mode === 'server'
      ? [h('a', { class: 'btn ghost', href: exportUrl, download: true }, 'Download a copy (JSON)'), erase]
      : [h('p', { class: 'field-hint' }, 'This demo keeps your changes in this browser only.'), erase];

  const dialog = openDialog({
    title: 'Settings',
    wide: true,
    body: h(
      'div',
      { class: 'settings' },
      h('section', {}, h('h3', {}, 'App name'), appNameForm()),
      quotes.el,
      h('section', {}, h('h3', {}, 'Your data'), h('div', { class: 'settings-actions' }, dataActions)),
    ),
    onClose: unsubscribe,
  });
  return dialog;
}

export function thoughtRow(thought, onOpen) {
  const symbol = symbolById(thought.symbol);
  const layers = thought.layerCount ? plural(thought.layerCount, 'layer') : 'A seed';
  const insights = thought.insightCount ? `, ${plural(thought.insightCount, 'insight')}` : '';
  const chip = h('span', { class: `depth-chip ${thought.layerCount ? `depth-${Math.min(thought.layerCount, 8)}` : 'seed'}` }, String(thought.layerCount));
  return h(
    'li',
    {},
    h(
      'a',
      { class: 'thought-row', href: `#thought-${thought.id}`, onclick: onOpen },
      symbol ? medallionIcon(symbol, 34) : chip,
      h(
        'span',
        { class: 'thought-row-text' },
        h('span', { class: 'thought-row-name' }, thought.name),
        h('span', { class: 'thought-row-meta' }, `${symbol ? `${symbol.name}. ` : ''}${layers}${insights}. Changed ${monthDay(thought.updatedAt)}.`),
      ),
    ),
  );
}

export function openSymbolSheet(id) {
  const symbol = symbolById(id) ?? SYMBOLS[0];
  const here = state.thoughts
    .filter((thought) => thought.symbol === symbol.id || layersOn(thought, symbol.id) > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!here.length) {
    location.hash = `new-${symbol.id}`;
    return null;
  }
  const layers = here.reduce((sum, thought) => sum + layersOn(thought, symbol.id), 0);
  const dialog = openDialog({
    title: symbol.name,
    body: h(
      'div',
      { class: 'stack-gap' },
      h(
        'div',
        { class: 'symbol-sheet-head' },
        medallionIcon(symbol, 84),
        h('p', {}, `The ${symbol.animal.toLowerCase()}. ${plural(here.length, 'thought')} so far, ${plural(layers, 'layer')} built on it.`),
      ),
      h('ul', { class: 'thought-list' }, here.map((thought) => thoughtRow(thought, () => dialog.close()))),
    ),
    footer: [
      h(
        'button',
        {
          class: 'btn primary',
          type: 'button',
          onclick: () => {
            dialog.close();
            location.hash = `new-${symbol.id}`;
          },
        },
        icons.plus(16),
        h('span', {}, 'Start a new thought'),
      ),
    ],
  });
  return dialog;
}
