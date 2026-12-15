// The wording of the Home panels, kept apart from the DOM so it can be unit-tested.
//
// Exports
//   taskStatus(tasks)             "2 of 4 done" or "Nothing on the list yet".
//   clearedMessage(count)         the toast for "Clear finished tasks".
//   studyMeta(stats)              "1 h 55 min in the last 7 days", "Log time as you study", or "" until stats load.
//   subjectMeta(subject)          "2 h studied" or "Not started yet".
//   readingMeta(stats)            "94 pages in the last 7 days", or "" until stats load.
//   entryNote(count, day, today)  the words after the Feeling number: "entry today", "entries on Wed, Nov 18".
//   weekLabel(day, today)         "This week" or "Week of Nov 16".
//   sortReadings(readings)        reading, then want to read, then finished; most recently changed first.

import { dayLabel, formatMinutes, localDay, monthDay, plural } from './util.js';
import { weekStart } from '../../shared/activity.js';

export const taskStatus = (tasks) =>
  tasks.length ? `${tasks.filter((task) => task.done).length} of ${tasks.length} done` : 'Nothing on the list yet';

export const clearedMessage = (count) => `Cleared ${count === 1 ? '1 finished task' : `${count} finished tasks`}.`;

export function studyMeta(stats) {
  if (!stats) return '';
  const minutes = stats.study.minutesThisWeek;
  return minutes ? `${formatMinutes(minutes)} in the last 7 days` : 'Log time as you study';
}

export const subjectMeta = (subject) => (subject.minutesTotal ? `${formatMinutes(subject.minutesTotal)} studied` : 'Not started yet');

export const readingMeta = (stats) => (stats ? `${plural(stats.reading.pagesThisWeek, 'page')} in the last 7 days` : '');

export function entryNote(count, day, today = localDay()) {
  const label = dayLabel(day, today);
  const when = day === today ? 'today' : label === 'Yesterday' || label === 'Tomorrow' ? label.toLowerCase() : `on ${label}`;
  return `${count === 1 ? 'entry' : 'entries'} ${when}`;
}

export const weekLabel = (day, today = localDay()) =>
  weekStart(day) === weekStart(today) ? 'This week' : `Week of ${monthDay(weekStart(day))}`;

const ORDER = { reading: 0, 'to-read': 1, finished: 2 };
export const sortReadings = (readings) =>
  [...readings].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.updatedAt.localeCompare(a.updatedAt));
