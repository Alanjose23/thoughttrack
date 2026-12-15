// Line icons: 24-unit viewBox, 2 px round stroke, currentColor, aria-hidden (put the accessible
// label on the button that holds the icon).
//
// Exports
//   icons.<name>(size?)  an <svg> element. Names and default sizes: spiral 20, diamond 20 (diamond(size, filled)),
//                        check 18, plus 18, close 18, chevronLeft 18, chevronRight 18, back 18, list 20, gear 20,
//                        trash 18, more 20, dot 18 (dot(size, filled = true)), book 18, chart 16, thinking 16,
//                        feeling 16, willing 16.
//   spiralPath(cx, cy, turns, radius, steps = 120)  the "d" of an outward spiral that starts at (cx, cy).

import { s } from './util.js';

export function spiralPath(cx, cy, turns, radius, steps = 120) {
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = t * turns * Math.PI * 2;
    const r = t * radius;
    d += `${i ? 'L' : 'M'}${(cx + r * Math.cos(angle)).toFixed(2)} ${(cy + r * Math.sin(angle)).toFixed(2)}`;
  }
  return d;
}

const icon = (size, ...shapes) =>
  s('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    class: 'icon',
  }, ...shapes);

const path = (d) => s('path', { d });
const dotAt = (cx, r) => s('circle', { cx, cy: 12, r, fill: 'currentColor' });

export const icons = {
  spiral: (size = 20) => icon(size, path(spiralPath(12, 12, 3.2, 9.5))),
  diamond: (size = 20, filled = false) =>
    icon(size, s('path', { d: 'M12 3.2 20.8 12 12 20.8 3.2 12Z', fill: filled ? 'currentColor' : 'none' })),
  check: (size = 18) => icon(size, path('M5 12.5l4.2 4.2L19 7')),
  plus: (size = 18) => icon(size, path('M12 5v14M5 12h14')),
  close: (size = 18) => icon(size, path('M6 6l12 12M18 6 6 18')),
  chevronLeft: (size = 18) => icon(size, path('M15 5l-7 7 7 7')),
  chevronRight: (size = 18) => icon(size, path('M9 5l7 7-7 7')),
  back: (size = 18) => icon(size, path('M19 12H5M11 6l-6 6 6 6')),
  list: (size = 20) =>
    icon(size, path('M9 6h11M9 12h11M9 18h11'), ...[6, 12, 18].map((cy) => s('circle', { cx: 4.5, cy, r: 1 }))),
  gear: (size = 20) =>
    icon(
      size,
      s('circle', { cx: 12, cy: 12, r: 3.2 }),
      path('M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5'),
    ),
  trash: (size = 18) => icon(size, path('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3')),
  more: (size = 20) => icon(size, dotAt(5, 1.3), dotAt(12, 1.3), dotAt(19, 1.3)),
  dot: (size = 18, filled = true) =>
    icon(size, s('circle', { cx: 12, cy: 12, r: filled ? 5 : 4.5, fill: filled ? 'currentColor' : 'none' })),
  book: (size = 18) =>
    icon(size, path('M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5Z'), path('M12 6v13.5')),
  chart: (size = 16) => icon(size, path('M5 20v-7M12 20V5M19 20v-11')),
  thinking: (size = 16) => icon(size, s('circle', { cx: 12, cy: 12, r: 7.5 }), dotAt(12, 1.6)),
  feeling: (size = 16) => icon(size, path('M2.5 13c2.4-5 4.6-5 7 0s4.6 5 7 0 3.6-4 5-2')),
  willing: (size = 16) => icon(size, path('M4 12h14M13 6l6 6-6 6')),
};
