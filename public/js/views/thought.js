// Thought page view (placeholder until Task 5).
//
// Exports
//   renderThought(main, { id, symbol })   id: a thought's number, or null for a new thought; symbol: the symbol
//                                         id to build the first layer on (new thoughts only), or null.
//                                         Returns { destroy(), beforeLeave?() }.

import { h } from '../util.js';

export function renderThought(main, { id, symbol }) {
  const heading = id != null ? `Thought ${id}` : symbol ? `New thought on ${symbol}` : 'New thought';
  main.append(h('div', { class: 'placeholder' }, h('h1', {}, heading), h('p', {}, 'Placeholder: the drawing and layer card arrive in Task 5.')));
  return { destroy() {} };
}
