// The app's content dialogs (stubs until Tasks 4 and 6).
//
// Exports
//   openAllThoughts()    the All thoughts list (wide dialog).
//   openSettings()       app name, quotes and data (wide dialog).
//   openSymbolSheet(id)  the sheet for the symbol with this id (avarice … pride): the thoughts that start on it
//                        or have layers built on it. With nothing built on it, goes straight to #new-<id>.
//   thoughtRow(thought, onOpen?)  an <li> row for a thought summary: its 34 px medallion (or a depth chip when it
//                        has no symbol), name and meta "Pride. 7 layers, 2 insights. Changed Nov 18." Shared by
//                        the symbol sheet and All thoughts. onOpen() runs when the link is followed (close the dialog).

import { h, plural, monthDay } from './util.js';
import { openDialog } from './ui.js';
import { icons } from './icons.js';
import { symbolById, SYMBOLS } from '../../shared/symbols.js';
import { medallionIcon } from './symbols.js';
import { state } from './store.js';
import { layersOn } from './tally.js';

function placeholderDialog({ title, wide, body }) {
  const dialog = openDialog({
    title,
    wide,
    body,
    footer: [h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Close')],
  });
  return dialog;
}

export const openAllThoughts = () => placeholderDialog({ title: 'All thoughts', wide: true, body: h('p', { class: 'dialog-text' }, 'Placeholder: the list arrives in Task 6.') });

export const openSettings = () => placeholderDialog({ title: 'Settings', wide: true, body: h('p', { class: 'dialog-text' }, 'Placeholder: settings arrive in Task 6.') });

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
