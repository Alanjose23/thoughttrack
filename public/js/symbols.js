// Draws the seven pixel-art symbols as SVG (spec 6.2). A "symbol" is an entry of SYMBOLS from
// shared/symbols.js; look one up by id with symbolById.
//
// Exports
//   spritePaths(symbol)              [{ fill, d }] one path per colour, merging horizontal runs of the same
//                                    letter and extending each run by 0.04 right and below so no seams show.
//                                    Cached per symbol.
//   medallion(symbol, r, { crisp })  [circle.medal-bg, g.sprite, circle.medal-rim] centred on 0,0 with radius
//                                    r: the tint circle, the art 1.3 r across, and a rim with no stroke of its
//                                    own (CSS sets it: .medal-rim). crisp = sharp pixels for still icons;
//                                    leave it off for moving medallions. Returns an array to append into an <svg>/<g>.
//   medallionIcon(symbol, px = 28)   a standalone crisp <svg class="medal-icon sym-<id>"> (viewBox -20 -20 40 40,
//                                    r 18.5, a 2-unit --rule rim), aria-hidden: put the label on its container.
//   symbolLabel(symbol)              "Avarice (the toad)".

import { s } from './util.js';

const OVERLAP = 0.04;
const cache = new Map();

const num = (n) => String(+n.toFixed(2));

export function spritePaths(symbol) {
  if (cache.has(symbol.id)) return cache.get(symbol.id);
  const byColour = new Map();
  symbol.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const letter = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === letter) end++;
      if (letter !== '.') {
        const fill = symbol.palette[letter];
        const width = num(end - x + OVERLAP);
        byColour.set(fill, `${byColour.get(fill) ?? ''}M${x} ${y}h${width}v${num(1 + OVERLAP)}h-${width}Z`);
      }
      x = end;
    }
  });
  const paths = [...byColour].map(([fill, d]) => ({ fill, d }));
  cache.set(symbol.id, paths);
  return paths;
}

function sprite(symbol, size, { crisp = false } = {}) {
  const offset = (-size / 2).toFixed(2);
  return s(
    'g',
    {
      class: 'sprite',
      transform: `translate(${offset} ${offset}) scale(${(size / 16).toFixed(4)})`,
      'shape-rendering': crisp ? 'crispEdges' : null,
    },
    spritePaths(symbol).map(({ fill, d }) => s('path', { fill, d })),
  );
}

export function medallion(symbol, r, { crisp = false } = {}) {
  return [
    s('circle', { class: 'medal-bg', r, fill: symbol.tint }),
    sprite(symbol, r * 1.3, { crisp }),
    s('circle', { class: 'medal-rim', r }),
  ];
}

export function medallionIcon(symbol, px = 28) {
  return s(
    'svg',
    {
      class: `medal-icon sym-${symbol.id}`,
      viewBox: '-20 -20 40 40',
      width: px,
      height: px,
      'aria-hidden': 'true',
      focusable: 'false',
    },
    medallion(symbol, 18.5, { crisp: true }),
  );
}

export const symbolLabel = (symbol) => `${symbol.name} (the ${symbol.animal.toLowerCase()})`;
