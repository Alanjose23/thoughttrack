// The Your numbers panel (spec 4.3): six tiles that count up, and the 14-day activity chart.
//
// Exports
//   mountNumbers()   -> { el, reveal(), destroy() }. `el` is the <section class="numbers"> to put in the page.
//                       It draws state.stats and redraws when stats change. reveal() counts the tiles up from
//                       zero and grows the bars; call it once the panel is in the page.
//   The layout (two or three columns, chart beside or below) is by the panel's own width: numbers.css.

import { h, s, plural, dayLabel, monthDay, reducedMotion } from '../util.js';
import { state, subscribe } from '../store.js';
import { numberTiles, formatCount, chartLayout } from '../numbers-model.js';

const COUNT_UP_MS = 750;

export function mountNumbers() {
  const tiles = h('div', { class: 'tiles' });
  const figure = h('div', { class: 'fig' });
  const tip = h('div', { class: 'chart-tip', role: 'status' });
  const table = h('table', { class: 'sr-only' });
  const el = h(
    'section',
    { class: 'numbers', id: 'numbers', 'aria-labelledby': 'numbers-title' },
    h('h1', { class: 'band-title', id: 'numbers-title' }, 'Your numbers'),
    h(
      'div',
      { class: 'numbers-grid' },
      tiles,
      h(
        'figure',
        { class: 'activity' },
        h('figcaption', {}, h('span', { class: 'activity-title' }, 'Activity, last 14 days'), h('span', { class: 'activity-note' }, 'Layers added, tasks done, pages logged')),
        h('div', { class: 'fig-wrap' }, figure, tip),
        table,
      ),
    ),
  );

  // ---- tiles ---------------------------------------------------------------------------------

  const lastShown = new Map(); // tile label -> the value it last counted to

  function countUp(target, key, value, decimals) {
    const from = lastShown.get(key) ?? 0;
    lastShown.set(key, value);
    if (reducedMotion() || from === value) {
      target.textContent = formatCount(value, decimals);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - start) / COUNT_UP_MS);
      const eased = 1 - (1 - progress) ** 3;
      target.textContent = formatCount(from + (value - from) * eased, decimals);
      if (progress < 1 && target.isConnected) requestAnimationFrame(step);
    };
    target.textContent = formatCount(from, decimals);
    requestAnimationFrame(step);
  }

  function drawTiles(list) {
    tiles.replaceChildren();
    for (const tile of list) {
      const number = h('span', { class: 'tile-number' });
      tiles.append(
        h(
          'div',
          { class: 'tile' },
          h('p', { class: 'tile-label' }, tile.label),
          h('p', { class: 'tile-value' }, number, tile.unit ? h('span', { class: 'tile-unit' }, ` ${tile.unit}`) : null),
          h('p', { class: 'tile-note' }, tile.note),
        ),
      );
      countUp(number, tile.label, tile.value, Number.isInteger(tile.value) ? 0 : 1);
    }
  }

  // ---- the chart -----------------------------------------------------------------------------

  const drawTable = (activity, today) =>
    table.replaceChildren(
      h('caption', {}, 'Activity per day, last 14 days'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, 'Steps'))),
      h('tbody', {}, activity.map((day) => h('tr', {}, h('td', {}, dayLabel(day.day, today)), h('td', {}, String(day.count))))),
    );

  let drawnSize = '';
  let drawnActivity = '';

  // Drawn at the box's real pixel size, so text and lines stay crisp. Pass grow to animate the bars in.
  function drawChart(grow = false) {
    const { activity = [], today } = state.stats ?? {};
    const width = figure.clientWidth;
    const height = figure.clientHeight;
    drawnSize = `${width}x${height}`;
    tip.classList.remove('show'); // its bar is about to be replaced
    figure.replaceChildren();
    if (!width || !height || !activity.length) return;
    const { baseline, tickY, bars } = chartLayout(activity, width, height);
    const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true' });
    svg.append(s('line', { class: 'axis', x1: 0, x2: width, y1: baseline + 0.5, y2: baseline + 0.5 }));
    for (const bar of bars) {
      const barHeight = baseline - bar.top;
      const radius = Math.min(4, bar.width / 2, barHeight);
      const right = bar.left + bar.width;
      let shape = null;
      if (barHeight > 0) {
        shape = s('path', {
          class: `bar${bar.isToday ? ' today' : ''}${grow && !reducedMotion() ? ' grow' : ''}`,
          style: `--i:${bar.index}`,
          d: `M${bar.left} ${baseline}V${bar.top + radius}Q${bar.left} ${bar.top} ${bar.left + radius} ${bar.top}H${right - radius}Q${right} ${bar.top} ${right} ${bar.top + radius}V${baseline}Z`,
        });
        svg.append(shape);
      }
      if (bar.showValue) svg.append(s('text', { class: 'bar-value', x: bar.centre, y: bar.top - 6, 'text-anchor': 'middle' }, String(bar.count)));
      const hit = s('rect', { class: 'bar-hit', x: bar.centre - width / activity.length / 2, y: 0, width: width / activity.length, height });
      hit.addEventListener('pointerenter', () => {
        tip.replaceChildren(h('strong', {}, plural(bar.count, 'step')), h('span', {}, dayLabel(activity[bar.index].day, today)));
        tip.style.left = `${Math.min(Math.max(bar.centre, 50), width - 50)}px`;
        tip.style.top = `${Math.max(bar.top - 8, 4)}px`;
        tip.classList.add('show');
        shape?.classList.add('hover');
      });
      hit.addEventListener('pointerleave', () => {
        tip.classList.remove('show');
        shape?.classList.remove('hover');
      });
      svg.append(hit);
    }
    svg.append(
      s('text', { class: 'tick', x: 0, y: tickY }, monthDay(activity[0].day)),
      s('text', { class: 'tick', x: width, y: tickY, 'text-anchor': 'end' }, 'Today'),
    );
    figure.append(svg);
  }

  // ---- drawing -------------------------------------------------------------------------------

  let drawnTiles = '';

  // A refresh with the same numbers leaves the tiles and bars alone, so a count-up or a growing bar
  // isn't cut off when the fresh stats arrive a moment after the page opens.
  function draw({ force = false } = {}) {
    const stats = state.stats;
    if (!stats) return;
    const list = numberTiles(stats);
    const tilesKey = JSON.stringify(list);
    if (force || tilesKey !== drawnTiles) {
      drawnTiles = tilesKey;
      drawTiles(list);
    }
    drawTable(stats.activity, stats.today);
    const activityKey = JSON.stringify(stats.activity);
    if (force || activityKey !== drawnActivity) {
      drawnActivity = activityKey;
      drawChart(true);
    }
  }

  const resizeObserver = new ResizeObserver(() => {
    if (drawnSize !== `${figure.clientWidth}x${figure.clientHeight}`) drawChart();
  });
  resizeObserver.observe(figure);
  const unsubscribe = subscribe((patch) => 'stats' in patch && draw());
  draw();

  return {
    el,
    reveal() {
      lastShown.clear();
      draw({ force: true });
    },
    destroy() {
      unsubscribe();
      resizeObserver.disconnect();
    },
  };
}
