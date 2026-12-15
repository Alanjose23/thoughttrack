// Browser-free checks of the front-end helpers (util.js, symbols.js, api.js) and the CSS tokens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plural, formatMinutes, dayLabel, localDay, monthDay } from '../public/js/util.js';
import { spritePaths, symbolLabel } from '../public/js/symbols.js';
import { api } from '../public/js/api.js';
import { SYMBOLS } from '../shared/symbols.js';

test('plural picks the unit by count', () => {
  assert.equal(plural(1, 'thought'), '1 thought');
  assert.equal(plural(0, 'layer'), '0 layers');
  assert.equal(plural(3, 'layer'), '3 layers');
  assert.equal(plural(2, 'day', 'days'), '2 days');
});

test('formatMinutes reads naturally', () => {
  assert.equal(formatMinutes(45), '45 min');
  assert.equal(formatMinutes(59), '59 min');
  assert.equal(formatMinutes(60), '1 h');
  assert.equal(formatMinutes(90), '1 h 30 min');
  assert.equal(formatMinutes(115), '1 h 55 min');
});

test('localDay formats a local date and monthDay a short one', () => {
  assert.equal(localDay(new Date(2026, 10, 5, 23, 59)), '2026-11-05');
  assert.match(monthDay('2026-11-18'), /Nov.*18|18.*Nov/);
});

test('dayLabel names today, yesterday and tomorrow, then shows the date', () => {
  assert.equal(dayLabel('2026-11-18', '2026-11-18'), 'Today');
  assert.equal(dayLabel('2026-11-17', '2026-11-18'), 'Yesterday');
  assert.equal(dayLabel('2026-11-19', '2026-11-18'), 'Tomorrow');
  assert.equal(dayLabel('2026-11-30', '2026-12-01'), 'Yesterday');
  assert.equal(dayLabel('2027-01-01', '2026-12-31'), 'Tomorrow');
  const other = dayLabel('2026-11-25', '2026-11-18'); // a Wednesday
  assert.match(other, /Wed/);
  assert.match(other, /Nov/);
  assert.match(other, /25/);
});

test('spritePaths merges horizontal runs into one path per colour with a 0.04 overlap', () => {
  const symbol = { id: 'test-merge', palette: { a: '#111111', b: '#222222' }, rows: ['aab.aa', '.b....'] };
  assert.deepEqual(spritePaths(symbol), [
    { fill: '#111111', d: 'M0 0h2.04v1.04h-2.04ZM4 0h2.04v1.04h-2.04Z' },
    { fill: '#222222', d: 'M2 0h1.04v1.04h-1.04ZM1 1h1.04v1.04h-1.04Z' },
  ]);
  assert.equal(spritePaths(symbol), spritePaths(symbol), 'cached');
});

test('every symbol sprite is covered exactly: the runs add up to its filled pixels', () => {
  for (const symbol of SYMBOLS) {
    const filled = symbol.rows.join('').replace(/\./g, '').length;
    const paths = spritePaths(symbol);
    const covered = paths.flatMap(({ d }) => [...d.matchAll(/h([\d.]+)v/g)]).reduce((sum, m) => sum + Number(m[1]) - 0.04, 0);
    assert.ok(Math.abs(covered - filled) < 1e-6, `${symbol.id}: ${covered} vs ${filled}`);
    assert.equal(new Set(paths.map((p) => p.fill)).size, paths.length, `${symbol.id}: one path per colour`);
  }
});

test('symbolLabel names the animal', () => {
  assert.equal(symbolLabel(SYMBOLS[0]), 'Avarice (the toad)');
});

test('styles.css has a tint token for each symbol, matching shared/symbols.js', () => {
  const css = readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  for (const { id, tint } of SYMBOLS) assert.match(css, new RegExp(`--tint-${id}: ${tint};`));
});

test('api: errors carry the server message, and a dead network gets the friendly one', async (t) => {
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));

  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Thought not found.' } }), { status: 404 });
  await assert.rejects(api.thoughts.get(9), { message: 'Thought not found.' });

  globalThis.fetch = async () => new Response('oops', { status: 502 });
  await assert.rejects(api.health(), { message: 'The server answered 502.' });

  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(api.health(), { message: 'Can’t reach the server. Check that it’s running (npm start), then try again.' });

  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(null, { status: 204 });
  };
  assert.equal(await api.tasks.remove(4), null);
  assert.deepEqual([seen.url, seen.init.method], ['/api/tasks/4', 'DELETE']);
  await api.stats();
  assert.match(seen.url, /^\/api\/stats\?days=14&tz=/);
  await api.thoughts.ofDay('2026-11-18');
  assert.match(seen.url, /^\/api\/thoughts-of-day\?day=2026-11-18&tz=/);
});
