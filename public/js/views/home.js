// Home view (placeholder until Task 4).
//
// Exports
//   renderHome(main)   render into main; returns { destroy() } (and optionally beforeLeave(): Promise<boolean>).

import { h } from '../util.js';

export function renderHome(main) {
  main.append(h('div', { class: 'placeholder' }, h('h1', {}, 'Home'), h('p', {}, 'Placeholder: the ring and panels arrive in Task 4.')));
  return { destroy() {} };
}
