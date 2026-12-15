// The loops drawing on the thought page (spec 4.2, 7; design D3, D4, D6): one rotating loop per layer,
// each carrying its layer's animal, with a caption underneath.
//
// Exports
//   createSpiral(container, { onSelect(depth) }) -> { el, update(changes), setPointing(depth | null),
//                                                     grow(depth), pop(depth), destroy() }
//       Builds the drawing (.spiral-wrap: the svg inside .spiral-box, then the caption) and appends it to
//       container. onSelect(depth) runs when a loop is clicked or gets Enter/Space.
//       update({ layers, activeDepth })  draws the layers. Either key may be left out to keep its last value.
//           layer = { depth, symbol (id or null), title, details, isInsight, saved }. A draft has saved: false.
//           activeDepth is the layer open in the card (orange loop, number pill, default caption).
//           Cheap enough for every keystroke (D4): loops are kept and edited in place, so nothing restarts
//           (D3) and focus stays put; only changed attributes are written. Loops that appear after the
//           first update play ring-grow by themselves; a loop that goes away just leaves.
//       setPointing(depth | null)  shows that layer in the caption in muted colour (null: back to the
//           active layer). Hovering or focusing a loop does this already.
//       grow(depth)  plays ring-grow on that loop (call it after update when a draft was saved).
//       pop(depth)   plays the pop on that loop's animal (call it after update when an animal was picked).
//       destroy()    stops watching the size and the motion setting; the caller removes el.
//   Pure maths (unit-tested): SIZE, CENTRE, MAX_R, INNER_MIN, loopStep, loopRadius, loopPeriod, drawingScale,
//       cropBox, medallionAngle, loopDelay, wobblePath, polar.
//
// D3: every loop gets a negative animation-delay of (time since this module loaded) mod (its period), so a
// loop created later starts at the angle it would have reached anyway. Nothing here restarts a turn.

import { h, s, reducedMotion } from '../util.js';
import { symbolById } from '../../../shared/symbols.js';
import { medallion, symbolLabel } from '../symbols.js';

export const SIZE = 520;
export const CENTRE = SIZE / 2;
export const MAX_R = 226; // layer 1, the outermost loop
export const INNER_MIN = 44; // the innermost loop stays clear of the seed
const MAX_STEP = 32;
const MEDAL_RADIUS = 20; // times k
const DOT_RADIUS = 6.5; // times k
const SEED_PATH = 'M0 -15C10 -9 10 9 0 15C-10 9 -10 -9 0 -15Z';
const SEED_SHINE = 'M-3 -8C0 -3 0 3 -3 8';

const pageEpoch = performance.now();

// ---- pure maths ----------------------------------------------------------------------------------

export const loopStep = (count) => Math.min(MAX_STEP, (MAX_R - INNER_MIN) / Math.max(count - 1, 1));

export const loopRadius = (index, count) => MAX_R - index * loopStep(count);

export const loopPeriod = (index) => Math.max(4.5, 13 - 1.6 * index); // seconds per turn

// Drawing units per rendered pixel, so marks stay legible when the drawing is small.
export const drawingScale = (renderedWidth) => Math.max(1, (0.8 * SIZE) / (renderedWidth || SIZE));

// The viewBox is cropped top and bottom to the outer loop plus 16 k, so the caption sits right under it.
export function cropBox(k) {
  const half = Math.min(CENTRE, MAX_R + 16 * k);
  return { top: CENTRE - half, height: 2 * half };
}

export const medallionAngle = (index) => -90 + ((index * 137.5) % 360);

// Seconds, negative: how far into its turn a loop already is, as if it had been turning since the epoch.
export const loopDelay = (periodSeconds, now = performance.now(), epoch = pageEpoch) =>
  -(((now - epoch) % (periodSeconds * 1000)) / 1000);

export function polar(radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return [CENTRE + radius * Math.cos(radians), CENTRE + radius * Math.sin(radians)];
}

// A hand-wobbled circle (120 segments); the hit stroke uses a true circle (wobble = false).
export function wobblePath(radius, seed, wobble = true) {
  let d = '';
  for (let step = 0; step <= 120; step++) {
    const t = (step / 120) * Math.PI * 2;
    const scale = wobble ? 1 + 0.007 * Math.sin(3 * t + seed) + 0.004 * Math.sin(5 * t + seed * 1.7) : 1;
    d += `${step ? 'L' : 'M'}${(CENTRE + radius * scale * Math.cos(t)).toFixed(1)} ${(CENTRE + radius * scale * Math.sin(t)).toFixed(1)}`;
  }
  return `${d}Z`;
}

// ---- the drawing -----------------------------------------------------------------------------------

const hasWriting = (layer) => !!(layer.title.trim() || layer.details.trim());

// Replays a one-shot CSS animation class, and drops the class when it ends so it can be replayed.
function replay(element, className) {
  element.classList.remove(className);
  void element.getBoundingClientRect();
  element.classList.add(className);
}

export function createSpiral(container, { onSelect }) {
  const svg = s('svg', { class: 'growth', viewBox: `0 0 ${SIZE} ${SIZE}`, role: 'group', 'aria-label': 'This thought’s layers, from the outside in' });
  const box = h('div', { class: 'spiral-box' }, svg);
  const caption = h('p', { class: 'spiral-caption' });
  const wrap = h('div', { class: 'spiral-wrap' }, box, caption);

  const loopsLayer = s('g', { class: 'rings' });
  const marks = s('g', { class: 'marks', 'aria-hidden': 'true' });
  const seedTitle = s('title');
  const seed = s(
    'g',
    { class: 'seed' },
    s('path', { class: 'seed-body', d: SEED_PATH }),
    s('path', { class: 'seed-shine', d: SEED_SHINE }),
    seedTitle,
  );
  svg.append(loopsLayer, marks, seed);
  container.append(wrap);

  const loops = new Map(); // depth -> { depth, g, hit, line, index, radius, step, marker }
  let layers = [];
  let activeDepth = 1;
  let pointing = null;
  let k = drawingScale(svg.getBoundingClientRect().width);
  let drawn = false;

  function createLoop(depth) {
    const hit = s('path', { class: 'ring-hit' });
    const line = s('path', { class: 'ring-line' });
    const g = s('g', { class: 'growth-ring', role: 'button', tabindex: 0, 'data-depth': depth }, hit, line);
    const loop = { depth, g, hit, line, index: -1, radius: null, step: null, marker: null };
    const point = () => setPointing(depth);
    const leave = () => setPointing(null);
    g.addEventListener('click', () => onSelect(depth));
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(depth);
      }
    });
    g.addEventListener('pointerenter', point);
    g.addEventListener('pointerleave', leave);
    g.addEventListener('focus', point);
    g.addEventListener('blur', leave);
    line.addEventListener('animationend', () => line.classList.remove('just-grown'));
    return loop;
  }

  // The animal (or the small circle) on a loop. Rebuilt only when what it shows changes.
  function syncMarker(loop, layer, index, radius) {
    const angle = medallionAngle(index);
    const [x, y] = polar(radius, angle);
    const symbol = layer.symbol ? symbolById(layer.symbol) : null;
    const kind = symbol ? `${symbol.id}|${k}|${layer.depth}` : `dot|${k}`;
    if (loop.marker?.kind !== kind) {
      loop.marker?.el.remove();
      if (symbol) {
        const art = s('g', { class: 'orbit-medal-art' }, medallion(symbol, MEDAL_RADIUS * k));
        art.addEventListener('animationend', () => art.classList.remove('pop'));
        const el = s('g', { class: 'orbit-medal' }, art, s('title', {}, `Layer ${layer.depth}, built on ${symbolLabel(symbol)}`));
        loop.marker = { kind, el, art };
      } else {
        loop.marker = { kind, el: s('circle', { class: 'orbit-dot', r: DOT_RADIUS * k }) };
      }
      loop.g.append(loop.marker.el);
    }
    const { el } = loop.marker;
    el.classList.toggle('saved', layer.saved);
    if (symbol) {
      // Head outward, so the animal turns with its loop. Upright when motion is reduced.
      el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${reducedMotion() ? 0 : angle + 90})`);
    } else {
      el.setAttribute('cx', x.toFixed(1));
      el.setAttribute('cy', y.toFixed(1));
    }
  }

  function syncLoop(loop, layer, index, count) {
    const radius = loopRadius(index, count);
    const step = loopStep(count);
    if (loop.index !== index) {
      const period = loopPeriod(index);
      loop.g.style.setProperty('--period', `${period}s`);
      loop.g.style.animationDelay = `${loopDelay(period).toFixed(3)}s`;
    }
    if (loop.index !== index || loop.radius !== radius) {
      loop.hit.setAttribute('d', wobblePath(radius, index, false));
      loop.line.setAttribute('d', wobblePath(radius, index + 1));
    }
    if (loop.step !== step) loop.hit.setAttribute('stroke-width', Math.max(10, step * 0.85));
    Object.assign(loop, { index, radius, step });

    const active = layer.depth === activeDepth;
    loop.g.classList.toggle('active', active);
    loop.g.classList.toggle('draft', !layer.saved);
    loop.g.classList.toggle('hover', pointing === layer.depth);
    if (active) loop.g.setAttribute('aria-current', 'true');
    else loop.g.removeAttribute('aria-current');
    const name = layer.title.trim() || (hasWriting(layer) ? 'untitled' : 'not written yet');
    loop.g.setAttribute('aria-label', `Layer ${layer.depth}: ${name}${layer.saved ? '' : ' (not saved yet)'}`);
    syncMarker(loop, layer, index, radius);
  }

  function syncNumberPill() {
    const index = layers.findIndex((layer) => layer.depth === activeDepth);
    if (index < 0) return marks.replaceChildren();
    const width = (String(activeDepth).length * 8 + 14) * k;
    marks.replaceChildren(
      s(
        'g',
        { class: 'mark-num active', transform: `translate(${CENTRE} ${(CENTRE + loopRadius(index, layers.length)).toFixed(1)})` },
        s('rect', { x: -width / 2, y: -9.5 * k, width, height: 19 * k, rx: 9.5 * k }),
        s('text', { 'font-size': 12.5 * k, dy: '0.35em', 'text-anchor': 'middle' }, String(activeDepth)),
      ),
    );
  }

  function syncCaption() {
    if (!layers.length) {
      caption.classList.remove('muted');
      return caption.replaceChildren(h('span', {}, 'Write the first layer to begin.'));
    }
    const shown = pointing ?? activeDepth;
    const layer = layers.find((candidate) => candidate.depth === shown);
    caption.classList.toggle('muted', shown !== activeDepth);
    if (!layer) return caption.replaceChildren();
    caption.replaceChildren(
      h('span', { class: 'spiral-caption-depth' }, layer.saved ? `Layer ${layer.depth}` : `Layer ${layer.depth}, not saved yet`),
      h('span', {}, layer.title.trim() || (hasWriting(layer) ? 'Untitled layer' : 'Not written yet')),
      ...(layer.isInsight ? [h('span', { class: 'pill orange spiral-insight' }, 'Insight')] : []),
    );
  }

  function sync() {
    const count = layers.length;
    const present = new Set(layers.map((layer) => layer.depth));
    for (const [depth, loop] of loops) {
      if (present.has(depth)) continue;
      loop.g.remove();
      loops.delete(depth);
      if (pointing === depth) pointing = null;
    }
    layers.forEach((layer, index) => {
      let loop = loops.get(layer.depth);
      if (!loop) {
        loop = createLoop(layer.depth);
        if (drawn) loop.line.classList.add('just-grown');
        loops.set(layer.depth, loop);
        loopsLayer.append(loop.g); // layers arrive in depth order, so this is also the stacking order
      }
      syncLoop(loop, layer, index, count);
    });
    drawn = drawn || count > 0;

    const { top, height } = cropBox(k);
    svg.setAttribute('viewBox', `0 ${top.toFixed(1)} ${SIZE} ${height.toFixed(1)}`);
    box.style.aspectRatio = `${SIZE} / ${height.toFixed(1)}`;
    seed.setAttribute('transform', `translate(${CENTRE} ${CENTRE}) rotate(-28) scale(${k})`);
    seedTitle.textContent = layers.some((layer) => layer.saved)
      ? 'The seed at the center: each layer brings you closer'
      : 'The seed: save layers to work your way in';
    syncNumberPill();
    syncCaption();
  }

  function setPointing(depth) {
    pointing = depth;
    for (const loop of loops.values()) loop.g.classList.toggle('hover', loop.depth === depth);
    syncCaption();
  }

  let width = 0;
  const resizeObserver = new ResizeObserver(([entry]) => {
    const next = Math.round(entry.contentRect.width);
    if (!next || next === width) return;
    width = next;
    k = drawingScale(next);
    sync();
  });
  resizeObserver.observe(svg);
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  motionQuery.addEventListener('change', sync);

  sync();

  return {
    el: wrap,
    update(changes) {
      if (changes.layers) layers = [...changes.layers].sort((a, b) => a.depth - b.depth);
      if (changes.activeDepth !== undefined) activeDepth = changes.activeDepth;
      sync();
    },
    setPointing,
    grow(depth) {
      const loop = loops.get(depth);
      if (loop) replay(loop.line, 'just-grown');
    },
    pop(depth) {
      const art = loops.get(depth)?.marker?.art;
      if (art) replay(art, 'pop');
    },
    destroy() {
      resizeObserver.disconnect();
      motionQuery.removeEventListener('change', sync);
    },
  };
}
