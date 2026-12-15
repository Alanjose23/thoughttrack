// The ring of seven symbols on Home (spec 3.4): a turning wheel of pixel-art medallions that grow with the
// layers built on them.
//
// Exports
//   mountRing(el, { onPick }) -> { hub, update(thoughts), playPending(), destroy() }
//       Builds the ring inside el. hub is the empty element in the middle (the centre mark goes there).
//       update(thoughts) draws the sizes, tallies and labels from thought summaries (call it on every
//       `thoughts` patch). onPick(symbolId) runs after a click or Enter/Space on a symbol (after the ripple).
//       playPending() pops the symbol named by markNewThought(), once; call it after the data has refreshed.
//   markNewThought(symbolId)   THE POP HOOK. The thought page calls it after a new thought is created
//                              (pass the thought's symbol id, or null). The next Home visit pops that symbol
//                              once its data has refreshed. Nothing happens if Home is not shown.
//   Pure geometry and physics (unit-tested): growth, radiusAt, symbolRadius, symbolAngle, polar, trackPath,
//   stepSpeed, shortestAngle, smoothVelocity, clamp.
//
// Module state (kept between visits so the wheel carries on): the rotation, the symbols' last drawn growth
// (for grow-in) and whether the spin-up has been used.

import { s, plural, reducedMotion } from '../util.js';
import { SYMBOLS } from '../../../shared/symbols.js';
import { medallion, symbolLabel } from '../symbols.js';
import { symbolTallies } from '../tally.js';

const VIEW = 640;
const CENTRE = VIEW / 2;
const TRACK_RADIUS = 226;
const STEP = 360 / SYMBOLS.length;
const PACE = 16; // degrees per second, clockwise
const POINT_PACE = 4; // while pointing at a symbol or with focus inside
const SPIN_UP = 150;
const KEY_KICK = 90;
const MAX_FLING = 260;
const DRAG_THRESHOLD = 6; // pixels before a press becomes a drag

// ---- pure geometry and physics ---------------------------------------------------------------

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export const growth = (layers) => 1 - Math.exp(-layers / 8);

// unit = drawing units per rendered pixel; the symbols are drawn bigger on small screens.
// radiusAt takes a growth level (0..1), symbolRadius a layer count.
export function radiusAt(level, unit) {
  const k = Math.max(1, 0.75 * unit);
  const smallest = Math.min(34 * k, 50);
  const biggest = Math.min(56 * k, 64);
  return smallest + (biggest - smallest) * level;
}

export const symbolRadius = (layers, unit) => radiusAt(growth(layers), unit);

export const symbolAngle = (index, rotation) => -90 + index * STEP + rotation;

export function polar(radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return [CENTRE + radius * Math.cos(radians), CENTRE + radius * Math.sin(radians)];
}

export function trackPath(radius = TRACK_RADIUS, phase = 0.7) {
  let d = '';
  for (let i = 0; i <= 144; i++) {
    const t = (i / 144) * Math.PI * 2;
    const r = radius + 1.4 * Math.sin(3 * t + phase) + 0.8 * Math.sin(7 * t + phase * 2);
    d += `${i ? 'L' : 'M'}${(CENTRE + r * Math.cos(t)).toFixed(1)} ${(CENTRE + r * Math.sin(t)).toFixed(1)}`;
  }
  return `${d}Z`;
}

// One frame of easing towards the target speed; dt is capped at 50 ms so a stalled tab doesn't jump.
export function stepSpeed(speed, target, dt) {
  const rate = speed > target + 20 ? 1.4 : 2.5;
  return speed + (target - speed) * Math.min(1, Math.min(dt, 0.05) * rate);
}

// An angle difference folded into -180..180 so a drag across the top doesn't jump a whole turn.
export function shortestAngle(delta) {
  if (delta > 180) return delta - 360;
  if (delta < -180) return delta + 360;
  return delta;
}

export const smoothVelocity = (previous, latest) => previous * 0.6 + latest * 0.4;

// ---- module state ----------------------------------------------------------------------------

let rotation = 0;
let spunUp = false;
let pendingPop = null;
const lastGrowth = new Map(); // symbol id -> the growth it was last drawn with

export function markNewThought(symbolId) {
  pendingPop = symbolId ?? null;
}

// ---- the ring --------------------------------------------------------------------------------

export function mountRing(el, { onPick }) {
  const svg = s('svg', {
    class: 'ring',
    viewBox: `0 0 ${VIEW} ${VIEW}`,
    role: 'group',
    'aria-label': 'The seven symbols. Each one grows with the layers you write under it.',
  });
  const hub = Object.assign(document.createElement('div'), { className: 'hub' });
  const wrap = Object.assign(document.createElement('div'), { className: 'ring-wrap' });
  wrap.append(svg, hub);
  el.append(wrap);

  const dragBand = s('circle', { class: 'ring-drag', cx: CENTRE, cy: CENTRE, r: TRACK_RADIUS, 'stroke-width': 130 });
  const track = s('path', { class: 'track-line', d: trackPath() });
  const nodesLayer = s('g', { class: 'nodes' });
  svg.append(dragBand, track, nodesLayer);

  let tallies = new Map();
  let nodes = []; // { group, turn, label, halfW, halfH, r }
  let unit = 1;
  let width = 0;

  let speed = spunUp ? PACE : SPIN_UP;
  spunUp = true;
  let target = PACE;
  let pointing = false;
  let focusInside = false;
  let visible = true;
  let frame = 0;
  let lastTime = 0;

  const slowed = () => (pointing || focusInside ? POINT_PACE : PACE);

  // ---- drawing ----

  function measure() {
    const rendered = svg.getBoundingClientRect().width || VIEW;
    width = Math.round(rendered);
    unit = VIEW / rendered;
  }

  function draw() {
    measure();
    const focusedId = svg.contains(document.activeElement) ? document.activeElement.dataset?.symbol : null;
    nodesLayer.replaceChildren();
    nodes = [];
    pointing = false; // the node under the pointer was just replaced
    const fontSize = 14 * unit;

    SYMBOLS.forEach((symbol, index) => {
      const tally = tallies.get(symbol.id) ?? { thoughts: 0, layers: 0 };
      const level = growth(tally.layers);
      const r = symbolRadius(tally.layers, unit);
      const before = lastGrowth.get(symbol.id);
      const grew = before != null && level > before + 1e-3;
      lastGrowth.set(symbol.id, level);

      const text = s('text', { 'font-size': fontSize, 'text-anchor': 'middle', dy: '0.35em' }, symbol.name);
      const tag = s('rect', { rx: fontSize * 0.7 });
      const label = s('g', { class: 'node-label', 'aria-hidden': 'true' }, tag, text);
      const turn = s('g', { class: 'node-turn' }, s('g', { class: 'node-art' }, medallion(symbol, r)));
      const classes = ['node', `sym-${symbol.id}`];
      if (!tally.thoughts && !tally.layers) classes.push('empty');
      if (grew) classes.push('grew');
      const description = tally.thoughts || tally.layers
        ? `${plural(tally.thoughts, 'thought')} starting here, ${plural(tally.layers, 'layer')} built on it`
        : 'nothing yet';
      const from = grew ? (radiusAt(before, unit) / r).toFixed(3) : null;
      const group = s(
        'g',
        {
          class: classes.join(' '),
          role: 'button',
          tabindex: 0,
          style: `--i:${index}${from ? `;--from:${from}` : ''}`,
          'data-symbol': symbol.id,
          'data-r': r,
          'aria-label': `${symbolLabel(symbol)}: ${description}`,
        },
        s('circle', { class: 'node-hit', r: Math.max(r + 8, 24 * unit) }),
        turn,
        label,
      );
      group.addEventListener('pointerenter', () => { pointing = true; target = slowed(); });
      group.addEventListener('pointerleave', () => { pointing = false; target = slowed(); });
      group.addEventListener('click', () => activate(group, symbol.id));
      group.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        activate(group, symbol.id);
      });
      nodesLayer.append(group);

      // the text only has a width once it is in the page; fall back to a guess if it can't be measured
      let textWidth = 0;
      try {
        textWidth = text.getComputedTextLength();
      } catch {
        textWidth = 0;
      }
      textWidth ||= symbol.name.length * fontSize * 0.55;
      const halfW = textWidth / 2 + fontSize * 0.7;
      const halfH = fontSize * 0.95;
      tag.setAttribute('x', -halfW);
      tag.setAttribute('y', -halfH);
      tag.setAttribute('width', halfW * 2);
      tag.setAttribute('height', halfH * 2);
      nodes.push({ group, turn, label, r, halfW, halfH });
    });

    target = slowed();
    place();
    if (focusedId) nodesLayer.querySelector(`[data-symbol="${focusedId}"]`)?.focus({ preventScroll: true });
  }

  // Positions every symbol for the current rotation. The animals turn with the wheel (head outward)
  // unless motion is reduced; the name tags stay level.
  function place() {
    const still = reducedMotion();
    nodes.forEach(({ group, turn, label, r, halfW, halfH }, index) => {
      const angle = symbolAngle(index, rotation);
      const [x, y] = polar(TRACK_RADIUS, angle);
      group.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
      turn.setAttribute('transform', still ? '' : `rotate(${(angle + 90).toFixed(2)})`);
      const radians = (angle * Math.PI) / 180;
      const gap = r + 12 * unit;
      label.setAttribute(
        'transform',
        `translate(${(Math.cos(radians) * (gap + halfW)).toFixed(1)} ${(Math.sin(radians) * (gap + halfH)).toFixed(1)})`,
      );
    });
  }

  // ---- click: ripple, then pick ----

  function activate(group, symbolId) {
    if (drag.moved) return; // the click that ends a drag opens nothing
    const ripple = s('circle', { class: 'node-ripple', r: Number(group.dataset.r) });
    ripple.addEventListener('animationend', () => ripple.remove());
    group.querySelector('.node-art').after(ripple);
    setTimeout(() => onPick(symbolId), reducedMotion() ? 0 : 180);
  }

  // ---- the wheel ----

  function tick(now) {
    const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0;
    lastTime = now;
    if (!drag.moved) {
      speed = stepSpeed(speed, target, dt);
      rotation = (rotation + speed * dt) % 360;
    }
    place();
    frame = requestAnimationFrame(tick);
  }

  function restart() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (reducedMotion() || !visible) return;
    lastTime = 0;
    frame = requestAnimationFrame(tick);
  }

  svg.addEventListener('focusin', () => { focusInside = true; target = slowed(); });
  svg.addEventListener('focusout', () => { focusInside = false; target = slowed(); });
  svg.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    event.preventDefault();
    speed = direction * KEY_KICK;
    if (reducedMotion()) {
      rotation += direction * STEP;
      place();
    }
  });

  // ---- dragging: the wheel follows the pointer's angle, then keeps its velocity ----

  const drag = { down: false, moved: false, startAngle: 0, startRotation: 0, x: 0, y: 0, lastAngle: 0, lastTime: 0, velocity: 0 };

  function pointerAngle(event) {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return (Math.atan2(point.y - CENTRE, point.x - CENTRE) * 180) / Math.PI;
  }

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const angle = pointerAngle(event);
    Object.assign(drag, { down: true, moved: false, startAngle: angle, startRotation: rotation, x: event.clientX, y: event.clientY, lastAngle: angle, lastTime: performance.now(), velocity: 0 });
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag.down) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      svg.setPointerCapture(event.pointerId);
      svg.classList.add('dragging');
    }
    const angle = pointerAngle(event);
    rotation = drag.startRotation + shortestAngle(angle - drag.startAngle);
    const now = performance.now();
    const seconds = Math.max(1, now - drag.lastTime) / 1000;
    drag.velocity = smoothVelocity(drag.velocity, shortestAngle(angle - drag.lastAngle) / seconds);
    drag.lastAngle = angle;
    drag.lastTime = now;
    place();
  });
  const endDrag = () => {
    if (!drag.down) return;
    drag.down = false;
    svg.classList.remove('dragging');
    if (drag.moved) {
      speed = clamp(drag.velocity, -MAX_FLING, MAX_FLING);
      setTimeout(() => { drag.moved = false; }, 0); // after the click that follows the release
    }
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  // ---- observers ----

  const resizeObserver = new ResizeObserver(([entry]) => {
    const rendered = Math.round(entry.contentRect.width);
    if (rendered && rendered !== width) draw();
  });
  resizeObserver.observe(svg);
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    restart();
  });
  visibility.observe(svg);

  return {
    hub,
    update(thoughts) {
      tallies = symbolTallies(thoughts);
      draw();
      if (!frame) restart();
    },
    playPending() {
      const id = pendingPop;
      pendingPop = null;
      const group = id && nodesLayer.querySelector(`[data-symbol="${id}"]`);
      if (!group || reducedMotion()) return;
      group.classList.remove('planted');
      group.getBoundingClientRect(); // restart the animation
      group.classList.add('planted');
    },
    destroy() {
      resizeObserver.disconnect();
      visibility.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
