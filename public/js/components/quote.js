// The quote of the day under the ring (spec 3.6.1).
//
// Exports
//   quoteIndex(count, date = new Date())   today's quote: floor(Date.UTC(y, m, d) / 86 400 000) % count.
//   mountQuote(el) -> { update(quotes) }   fills el with the quote figure. Up to eight quotes get a row of
//                                          dot buttons, more get a "‹ n of m ›" pager. update() keeps the
//                                          quote you picked if it still exists, otherwise shows today's.

import { h } from '../util.js';
import { icons } from '../icons.js';

export function quoteIndex(count, date = new Date()) {
  if (!count) return 0;
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000) % count;
}

export function mountQuote(el) {
  let quotes = [];
  let picked = null; // set when you choose a quote yourself
  let shown = 0;

  const figure = h('figure', { class: 'quote' });
  el.append(figure);

  // The picker is built once per list and only its marks change, so a focused dot keeps focus.
  let dots = [];
  let pagerText = null;
  let text = [];

  function show(index) {
    shown = index;
    dots.forEach((dot, i) => dot.setAttribute('aria-current', i === index ? 'true' : 'false'));
    if (pagerText) pagerText.textContent = `${index + 1} of ${quotes.length}`;
    const quote = quotes[index];
    // new elements each time, so the fade replays
    text.forEach((node) => node.remove());
    text = [h('blockquote', {}, quote.text), quote.author ? h('figcaption', {}, quote.author) : null].filter(Boolean);
    figure.append(...text);
  }

  function pick(index) {
    picked = index;
    show(index);
  }

  function picker() {
    const count = quotes.length;
    dots = [];
    pagerText = null;
    if (count < 2) return null;
    if (count > 8) {
      pagerText = h('span', {});
      return h(
        'div',
        { class: 'quote-pager' },
        h('button', { class: 'dot-btn', type: 'button', 'aria-label': 'Previous quote', onclick: () => pick((shown - 1 + count) % count) }, icons.chevronLeft(14)),
        pagerText,
        h('button', { class: 'dot-btn', type: 'button', 'aria-label': 'Next quote', onclick: () => pick((shown + 1) % count) }, icons.chevronRight(14)),
      );
    }
    dots = quotes.map((_, i) =>
      h('button', { class: 'dot-btn', type: 'button', 'aria-label': `Quote ${i + 1} of ${count}`, onclick: () => pick(i) }, h('span', { class: 'dot' })),
    );
    return h('div', { class: 'quote-dots' }, dots);
  }

  return {
    update(next) {
      quotes = next;
      text = [];
      if (!quotes.length) {
        figure.replaceChildren(h('blockquote', { class: 'quote-empty' }, 'Add a favorite line in Settings and it will live here.'));
        return;
      }
      figure.replaceChildren(...[picker()].filter(Boolean)); // picker() is null for a single quote
      show(Math.min(picked ?? quoteIndex(quotes.length), quotes.length - 1));
    },
  };
}
