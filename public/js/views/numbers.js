// Your numbers view (placeholder until Task 6).
//
// Exports
//   renderNumbers(main)   render into main; returns { destroy() }.

import { h } from '../util.js';

export function renderNumbers(main) {
  main.append(h('div', { class: 'placeholder' }, h('h1', {}, 'Your numbers'), h('p', {}, 'Placeholder: the tiles and chart arrive in Task 6.')));
  return { destroy() {} };
}
