// Browser-free checks of the wording on the Home panels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskStatus, clearedMessage, studyMeta, subjectMeta, readingMeta, entryNote, weekLabel, sortReadings } from '../public/js/panel-text.js';

test('the checklist status counts done tasks', () => {
  assert.equal(taskStatus([]), 'Nothing on the list yet');
  assert.equal(taskStatus([{ done: true }, { done: false }, { done: true }, { done: false }]), '2 of 4 done');
  assert.equal(clearedMessage(1), 'Cleared 1 finished task.');
  assert.equal(clearedMessage(2), 'Cleared 2 finished tasks.');
});

test('study and reading meta lines', () => {
  assert.equal(studyMeta(null), '');
  assert.equal(studyMeta({ study: { minutesThisWeek: 0 } }), 'Log time as you study');
  assert.equal(studyMeta({ study: { minutesThisWeek: 115 } }), '1 h 55 min in the last 7 days');
  assert.equal(subjectMeta({ minutesTotal: 0 }), 'Not started yet');
  assert.equal(subjectMeta({ minutesTotal: 120 }), '2 h studied');
  assert.equal(readingMeta(null), '');
  assert.equal(readingMeta({ reading: { pagesThisWeek: 94 } }), '94 pages in the last 7 days');
  assert.equal(readingMeta({ reading: { pagesThisWeek: 1 } }), '1 page in the last 7 days');
});

test('the Feeling note names the day', () => {
  const today = '2026-11-18';
  assert.equal(entryNote(1, today, today), 'entry today');
  assert.equal(entryNote(0, today, today), 'entries today');
  assert.equal(entryNote(3, '2026-11-17', today), 'entries yesterday');
  assert.equal(entryNote(2, '2026-11-19', today), 'entries tomorrow');
  assert.match(entryNote(2, '2026-11-25', today), /^entries on .*Wed.*(Nov.*25|25.*Nov)/);
});

test('the week pill says "This week" for the current Monday-to-Sunday week', () => {
  assert.equal(weekLabel('2026-11-18', '2026-11-18'), 'This week');
  assert.equal(weekLabel('2026-11-16', '2026-11-22'), 'This week'); // Monday and Sunday of one week
  assert.equal(weekLabel('2026-11-22', '2026-11-16'), 'This week');
  assert.match(weekLabel('2026-11-11', '2026-11-18'), /^Week of (Nov.*9|9.*Nov)/); // Wed 11th -> Mon 9th
});

test('books sort reading, want to read, finished, then newest change first', () => {
  const book = (id, status, updatedAt) => ({ id, status, updatedAt });
  const sorted = sortReadings([book(1, 'finished', '2026-11-05'), book(2, 'to-read', '2026-11-01'), book(3, 'reading', '2026-11-02'), book(4, 'reading', '2026-11-09')]);
  assert.deepEqual(sorted.map((b) => b.id), [4, 3, 2, 1]);
});
