// The one state object. Views read `state` directly and subscribe to the keys they care about.
//
// state keys: mode ('server' | 'demo'), settings { appName, sampleData }, thoughts (list summaries),
//   tasks, itineraryDay ('YYYY-MM-DD'), note { day, thinking, updatedAt, week, willing, willingUpdatedAt },
//   dayThoughts (thoughts of the itinerary day), subjects, readings, quotes, stats (null until loaded).
//
// Exports
//   state                   the live object. Mutate it only through setState, except to copy a server
//                           answer into an item you already show (optimistic ticks must not re-render).
//   subscribe(fn)           fn(patch) runs after every setState; returns an unsubscribe function.
//                           Check `'tasks' in patch` to react to one key. Call the unsubscribe in destroy().
//   setState(patch)         Object.assign into state, then notify subscribers with the patch.
//   loadAll()               fetch everything for the itinerary day in parallel and set it (one patch).
//   Refresh helpers, each returning a promise of the new value (and setting state): refreshThoughts,
//   refreshStats, refreshDayThoughts (thoughts of state.itineraryDay), refreshTasks, refreshReadings,
//   refreshSubjects, refreshQuotes, refreshSettings.
//   selectItineraryDay(day) set itineraryDay at once (patch 1), then load that day's note and thoughts
//                           (patch 2: { note, dayThoughts }). Until patch 2 arrives state.note.day is
//                           still the old day. A slower, older call never overwrites a newer one.

import { api } from './api.js';
import { localDay } from './util.js';

export const state = {
  mode: 'server',
  settings: { appName: 'Inward', sampleData: false },
  thoughts: [],
  tasks: [],
  itineraryDay: localDay(),
  note: { day: localDay(), thinking: '', updatedAt: null, week: '', willing: '', willingUpdatedAt: null },
  dayThoughts: [],
  subjects: [],
  readings: [],
  quotes: [],
  stats: null,
};

const subscribers = new Set();

export function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export function setState(patch) {
  Object.assign(state, patch);
  for (const fn of [...subscribers]) fn(patch);
}

export async function loadAll() {
  const day = state.itineraryDay;
  const [settings, thoughts, tasks, note, dayThoughts, subjects, readings, quotes, stats] = await Promise.all([
    api.settings.get(),
    api.thoughts.list(),
    api.tasks.list(),
    api.notes.get(day),
    api.thoughts.ofDay(day),
    api.subjects.list(),
    api.readings.list(),
    api.quotes.list(),
    api.stats(),
  ]);
  setState({ settings, thoughts, tasks, note, dayThoughts, subjects, readings, quotes, stats });
}

// One helper per list: fetch, set under `key`, resolve with the value.
const refresher = (key, fetch) => async () => {
  const value = await fetch();
  setState({ [key]: value });
  return value;
};

export const refreshThoughts = refresher('thoughts', api.thoughts.list);
export const refreshStats = refresher('stats', () => api.stats());
export const refreshTasks = refresher('tasks', api.tasks.list);
export const refreshReadings = refresher('readings', api.readings.list);
export const refreshSubjects = refresher('subjects', api.subjects.list);
export const refreshQuotes = refresher('quotes', api.quotes.list);
export const refreshSettings = refresher('settings', api.settings.get);

export async function refreshDayThoughts() {
  const day = state.itineraryDay;
  const dayThoughts = await api.thoughts.ofDay(day);
  if (day === state.itineraryDay) setState({ dayThoughts });
  return dayThoughts;
}

export async function selectItineraryDay(day) {
  setState({ itineraryDay: day });
  const [note, dayThoughts] = await Promise.all([api.notes.get(day), api.thoughts.ofDay(day)]);
  if (day === state.itineraryDay) setState({ note, dayThoughts });
}
