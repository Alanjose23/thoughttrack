// Your numbers and All thoughts logic: tile values and notes, the name cut, chart geometry, search and sort.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberTiles, cutName, chartLayout, formatCount } from '../public/js/numbers-model.js';
import { visibleThoughts, SORTS } from '../public/js/thought-list.js';

const stats = (changes = {}) => ({
  today: '2026-11-18',
  thoughts: { total: 6, newThisWeek: 3, coresReached: 1 },
  layers: { total: 20, averageDepth: 3.3, deepest: { thoughtId: 2, name: 'Why I put things off', depth: 5 } },
  insights: { total: 3 },
  tasks: { doneToday: 2, open: 2 },
  study: { minutesThisWeek: 115, subjects: 2 },
  reading: { pagesThisWeek: 41, pagesTotal: 300, booksFinished: 1, inProgress: 1 },
  streak: { current: 5, best: 6 },
  activity: [],
  ...changes,
});

test('the six tiles carry the spec labels, values, units and notes', () => {
  assert.deepEqual(numberTiles(stats()), [
    { label: 'Thoughts', value: 6, note: '3 new in the last 7 days' },
    { label: 'Layers', value: 20, note: '3.3 per thought on average' },
    { label: 'Deepest thought', value: 5, unit: 'layers', note: 'Why I put things off' },
    { label: 'Tasks done today', value: 2, note: '2 still open' },
    { label: 'Pages this week', value: 41, note: 'plus 1 h 55 min of study' },
    { label: 'Streak', value: 5, unit: 'days', note: 'Best run: 6 days' },
  ]);
});

test('tile edge cases: no deepest thought, singular units, books finished note', () => {
  const empty = numberTiles(
    stats({ layers: { total: 0, averageDepth: 0, deepest: null }, study: { minutesThisWeek: 0, subjects: 0 }, streak: { current: 1, best: 1 } }),
  );
  assert.equal(empty[1].note, '0.0 per thought on average');
  assert.deepEqual(empty[2], { label: 'Deepest thought', value: 0, unit: 'layers', note: 'Save a layer to start one growing' });
  assert.equal(empty[4].note, '1 book finished');
  assert.deepEqual([empty[5].unit, empty[5].note], ['day', 'Best run: 1 day']);
  const one = numberTiles(stats({ layers: { total: 1, averageDepth: 1, deepest: { thoughtId: 1, name: 'x', depth: 1 } } }));
  assert.equal(one[2].unit, 'layer');
  const books = numberTiles(stats({ study: { minutesThisWeek: 0 }, reading: { pagesThisWeek: 0, booksFinished: 2 } }));
  assert.equal(books[4].note, '2 books finished');
});

test('cutName keeps 34 characters and cuts longer names to 33 plus an ellipsis', () => {
  const exact = 'a'.repeat(34);
  assert.equal(cutName(exact), exact);
  assert.equal(cutName('a'.repeat(35)), `${'a'.repeat(33)}…`);
  assert.equal(cutName(`${'a'.repeat(32)} ${'b'.repeat(10)}`), `${'a'.repeat(32)}…`); // the space before the cut goes
});

test('formatCount fixes the decimals', () => {
  assert.equal(formatCount(3, 0), '3');
  assert.equal(formatCount(3.3, 1), '3.3');
  assert.equal(formatCount(0, 1), '0.0');
});

test('chartLayout scales to the tallest day, marks today and labels today and the tallest', () => {
  const activity = [0, 2, 8, 4, 8].map((count, i) => ({ day: `2026-11-${14 + i}`, count }));
  const { baseline, tickY, bars } = chartLayout(activity, 500, 200);
  assert.equal(baseline, 178);
  assert.equal(tickY, 195);
  assert.equal(bars.length, 5);
  assert.equal(bars[0].width, 24); // 100 px slots, capped at 24
  assert.equal(bars[0].left, 38);
  assert.equal(bars[0].centre, 50);
  assert.equal(bars[2].top, 20); // the tallest reaches the top padding
  assert.equal(bars[1].top, 178 - (2 / 8) * 158);
  assert.equal(bars[0].top, 178); // zero is flat on the axis
  assert.deepEqual(bars.map((b) => b.isToday), [false, false, false, false, true]);
  assert.deepEqual(bars.map((b) => b.showValue), [false, false, true, false, true]); // first of the tied tallest, and today
});

test('chartLayout narrows bars to 62% of a slot and survives an all-zero week', () => {
  const quiet = Array.from({ length: 14 }, (_, i) => ({ day: `2026-11-${i + 1}`, count: 0 }));
  const { bars } = chartLayout(quiet, 140, 100);
  assert.equal(bars[0].width, 6.2);
  assert.ok(bars.every((b) => b.top === 78 && !b.showValue));
});

const thoughts = [
  { id: 1, name: 'Envy at work', layerCount: 2, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-10T10:00:00Z' },
  { id: 2, name: 'Pride of place', layerCount: 5, createdAt: '2026-11-03T10:00:00Z', updatedAt: '2026-11-05T10:00:00Z' },
  { id: 3, name: 'Late for envy', layerCount: 5, createdAt: '2026-10-20T10:00:00Z', updatedAt: '2026-11-12T10:00:00Z' },
];

test('visibleThoughts sorts three ways', () => {
  const ids = (sort) => visibleThoughts(thoughts, '', sort).map((t) => t.id);
  assert.deepEqual(ids('recent'), [3, 1, 2]);
  assert.deepEqual(ids('deep'), [3, 2, 1]); // equal depth: the more recently changed first
  assert.deepEqual(ids('oldest'), [3, 1, 2]);
  assert.deepEqual(SORTS.map((s) => s.label), ['Recently changed', 'Deepest first', 'Oldest first']);
});

test('visibleThoughts searches names ignoring case and outer spaces, and leaves its input alone', () => {
  assert.deepEqual(visibleThoughts(thoughts, '  ENVY ', 'recent').map((t) => t.id), [3, 1]);
  assert.deepEqual(visibleThoughts(thoughts, 'zzz', 'recent'), []);
  assert.deepEqual(thoughts.map((t) => t.id), [1, 2, 3]);
});
