// Browser-free checks of the ring's geometry and wheel physics, the tallies, the quote of the day and thoughtRow's inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { growth, radiusAt, symbolRadius, symbolAngle, polar, trackPath, stepSpeed, shortestAngle, smoothVelocity, clamp } from '../public/js/components/ring.js';
import { quoteIndex } from '../public/js/components/quote.js';
import { layersOn, symbolTallies } from '../public/js/tally.js';

test('symbols grow with layers, between the min and max radius', () => {
  assert.equal(growth(0), 0);
  assert.ok(Math.abs(growth(8) - (1 - Math.exp(-1))) < 1e-12);
  assert.equal(symbolRadius(0, 1), 34 * 1);
  assert.ok(symbolRadius(100, 1) < 56 && symbolRadius(100, 1) > 55.9);
  assert.ok(symbolRadius(3, 1) > symbolRadius(2, 1));
  // small screens: unit 1.6 -> k 1.2, capped at 50 and 64
  assert.equal(radiusAt(0, 2), 50);
  assert.equal(radiusAt(1, 2), 64);
  assert.ok(Math.abs(radiusAt(0, 1.6) - 34 * 1.2) < 1e-9);
});

test('symbols sit on the track, the first at the top', () => {
  assert.equal(symbolAngle(0, 0), -90);
  assert.ok(Math.abs(symbolAngle(1, 10) - (-90 + 360 / 7 + 10)) < 1e-9);
  const [x, y] = polar(226, -90);
  assert.ok(Math.abs(x - 320) < 1e-9 && Math.abs(y - 94) < 1e-9);
});

test('the track is a closed wobbly path of 145 points', () => {
  const d = trackPath();
  assert.ok(d.startsWith('M') && d.endsWith('Z'));
  assert.equal((d.match(/[ML]/g) ?? []).length, 145);
});

test('the wheel eases towards its target and never overshoots in one frame', () => {
  assert.equal(stepSpeed(16, 16, 0.016), 16);
  const eased = stepSpeed(150, 16, 0.016); // far above target: rate 1.4
  assert.ok(Math.abs(eased - (150 + (16 - 150) * 0.016 * 1.4)) < 1e-9);
  assert.ok(Math.abs(stepSpeed(16, 4, 0.016) - (16 + (4 - 16) * 0.016 * 2.5)) < 1e-9);
  assert.ok(Math.abs(stepSpeed(100, 16, 5) - stepSpeed(100, 16, 0.05)) < 1e-9, 'dt is capped at 50 ms');
  assert.ok(stepSpeed(30, 4, 100) >= 4);
});

test('drag helpers fold angles, smooth velocity and clamp', () => {
  assert.equal(shortestAngle(350), -10);
  assert.equal(shortestAngle(-350), 10);
  assert.equal(shortestAngle(40), 40);
  assert.ok(Math.abs(smoothVelocity(100, 0) - 60) < 1e-9);
  assert.equal(clamp(900, -260, 260), 260);
  assert.equal(clamp(-900, -260, 260), -260);
});

test('layersOn and symbolTallies count own-symbol layers and the layers without one', () => {
  const thoughts = [
    { symbol: 'avarice', layerCount: 3, layerSymbols: { avarice: 1, lust: 1 } }, // 1 layer has no symbol
    { symbol: 'envy', layerCount: 1, layerSymbols: {} },
    { symbol: null, layerCount: 2, layerSymbols: { lust: 2 } },
  ];
  assert.equal(layersOn(thoughts[0], 'avarice'), 2);
  assert.equal(layersOn(thoughts[0], 'lust'), 1);
  assert.equal(layersOn(thoughts[0], 'envy'), 0);
  const t = symbolTallies(thoughts);
  assert.deepEqual(t.get('avarice'), { thoughts: 1, layers: 2 });
  assert.deepEqual(t.get('lust'), { thoughts: 0, layers: 3 });
  assert.deepEqual(t.get('envy'), { thoughts: 1, layers: 1 });
  assert.equal(t.get('pride'), undefined);
});

test('the quote of the day follows the local calendar day', () => {
  assert.equal(quoteIndex(0), 0);
  const day = (y, m, d) => Math.floor(Date.UTC(y, m, d) / 86_400_000);
  assert.equal(quoteIndex(5, new Date(2026, 11, 15, 23, 59)), day(2026, 11, 15) % 5);
  assert.equal(quoteIndex(5, new Date(2026, 11, 16, 0, 1)), day(2026, 11, 16) % 5);
});

test('home.css has balanced braces', () => {
  const css = readFileSync(new URL('../public/css/home.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(css.split('{').length, css.split('}').length);
});
