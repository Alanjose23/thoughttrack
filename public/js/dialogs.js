// The app's content dialogs (stubs until Tasks 4 and 6).
//
// Exports
//   openAllThoughts()    the All thoughts list (wide dialog).
//   openSettings()       app name, quotes and data (wide dialog).
//   openSymbolSheet(id)  the sheet for the symbol with this id (avarice … pride).

import { h } from './util.js';
import { openDialog } from './ui.js';
import { symbolById, SYMBOLS } from '../../shared/symbols.js';
import { medallionIcon, symbolLabel } from './symbols.js';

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

export function openSymbolSheet(id) {
  const symbol = symbolById(id) ?? SYMBOLS[0];
  return placeholderDialog({ title: symbol.name, body: [medallionIcon(symbol, 84), h('p', { class: 'dialog-text' }, `${symbolLabel(symbol)}. Placeholder: the sheet arrives in Task 4.`)] });
}
