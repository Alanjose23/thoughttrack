// The mark in the middle of the ring (spec 3.5): a green spiral turning inward with a black cross standing
// over it. It is a link to the numbers page.
//
// Exports
//   centreMark()   the <a class="center-mark" href="#numbers">. The spiral's turning and the hover, active and
//                  focus styles are in home.css.

import { h, s } from '../util.js';
import { spiralPath } from '../icons.js';

const SPIRAL = spiralPath(0, 12, 3.3, 34, 260);
const CROSS = 'M0 -46V12M-15 -31H15';

export function centreMark() {
  return h(
    'a',
    { class: 'center-mark', href: '#numbers', 'aria-label': 'Your numbers', title: 'Your numbers' },
    s(
      'svg',
      { viewBox: '-50 -50 100 100', 'aria-hidden': 'true', focusable: 'false' },
      s('g', { class: 'mark-spiral' }, s('path', { d: SPIRAL })),
      // the paper halo keeps the cross clear of the spiral beneath it
      s('path', { class: 'cross-halo', d: CROSS }),
      s('path', { class: 'cross-line', d: CROSS }),
    ),
  );
}
