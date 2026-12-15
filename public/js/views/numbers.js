// Your numbers (spec 4.3): the panel on a page of its own. The router has already set the document title.
//
// Exports
//   renderNumbers(main)   render into main; returns { destroy() }.

import { h } from '../util.js';
import { refreshStats } from '../store.js';
import { showError } from '../ui.js';
import { mountNumbers } from '../components/numbers.js';

export function renderNumbers(main) {
  const numbers = mountNumbers();
  main.append(h('div', { class: 'numbers-page' }, numbers.el));
  numbers.reveal();
  refreshStats().catch(showError);
  return { destroy: numbers.destroy };
}
