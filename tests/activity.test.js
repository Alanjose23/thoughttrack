import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayFormatter, shiftDay, summarizeActivity, weekStart } from '../shared/activity.js';

const TZ = 'Pacific/Auckland'; // UTC+13 in January
const event = (createdAt, kind = 'task_done', amount = 1) => ({ kind, amount, createdAt });

test('dayFormatter uses the local day and falls back to UTC for a bad zone', () => {
  const instant = '2027-01-10T20:00:00Z'; // already the 11th in Auckland
  assert.equal(dayFormatter(TZ)(instant), '2027-01-11');
  assert.equal(dayFormatter('UTC')(instant), '2027-01-10');
  assert.equal(dayFormatter('Not/AZone')(instant), '2027-01-10');
  assert.equal(dayFormatter(TZ)(new Date(instant)), '2027-01-11');
});

test('shiftDay crosses month and year ends; weekStart is the Monday', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2027-03-01', -1), '2027-02-28');
  assert.equal(weekStart('2026-12-15'), '2026-12-14'); // a Tuesday
  assert.equal(weekStart('2026-12-14'), '2026-12-14');
  assert.equal(weekStart('2026-12-20'), '2026-12-14'); // Sunday
});

test('activity counts events by local day, oldest first, ignoring amounts of 0 or less', () => {
  const now = new Date('2027-01-11T01:00:00Z'); // Jan 11, 14:00 in Auckland
  const { today, activity } = summarizeActivity(
    [
      event('2027-01-10T20:00:00Z'), // Jan 11 locally (but Jan 10 in UTC)
      event('2027-01-10T01:00:00Z'), // Jan 10 locally
      event('2027-01-10T02:00:00Z', 'pages_read', -5), // corrections don't count
    ],
    { tz: TZ, days: 3, now },
  );
  assert.equal(today, '2027-01-11');
  assert.deepEqual(activity, [
    { day: '2027-01-09', count: 0 },
    { day: '2027-01-10', count: 1 },
    { day: '2027-01-11', count: 1 },
  ]);
});

test('streak ends today, or yesterday if today has nothing yet, and best is the longest run', () => {
  const now = new Date('2027-01-11T01:00:00Z'); // Jan 11 locally
  const days = (...ds) => ds.map((d) => event(`${d}T00:30:00Z`)); // 13:30 local, same date in Auckland
  // run of 3 ending yesterday, an older run of 4
  const idle = summarizeActivity(days('2027-01-08', '2027-01-09', '2027-01-10', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'), { tz: TZ, now });
  assert.deepEqual(idle.streak, { current: 3, best: 4 });
  // today counts as soon as it has activity
  const active = summarizeActivity(days('2027-01-11', '2027-01-10'), { tz: TZ, now });
  assert.deepEqual(active.streak, { current: 2, best: 2 });
  // a gap of a whole day breaks it
  const broken = summarizeActivity(days('2027-01-11', '2027-01-09'), { tz: TZ, now });
  assert.deepEqual(broken.streak, { current: 1, best: 1 });
  assert.deepEqual(summarizeActivity([], { tz: TZ, now }).streak, { current: 0, best: 0 });
});

test('weekSum adds a kind over today and the 6 days before it', () => {
  const now = new Date('2027-01-11T01:00:00Z');
  const { weekSum } = summarizeActivity(
    [
      event('2027-01-11T00:00:00Z', 'pages_read', 10), // today
      event('2027-01-04T20:00:00Z', 'pages_read', 7), // Jan 5 locally: 6 days back, counts
      event('2027-01-04T10:00:00Z', 'pages_read', 99), // Jan 4 locally: 7 days back, doesn't
      event('2027-01-09T00:00:00Z', 'pages_read', -3), // a correction lowers the sum
      event('2027-01-10T00:00:00Z', 'study_logged', 25),
    ],
    { tz: TZ, now },
  );
  assert.equal(weekSum('pages_read'), 14);
  assert.equal(weekSum('study_logged'), 25);
  assert.equal(weekSum('book_finished'), 0);
});
