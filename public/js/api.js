// The only module that knows URLs. Every function returns a promise of the parsed JSON body
// (null for 204). Failures throw an Error whose message is the server's `error.message`, or
// "Can't reach the server…" when the request never arrived. The viewer's time zone (`tz`) is
// added where the server needs it (stats, thoughts-of-day).
//
// Export: api (an object of functions, one per endpoint), exportUrl and keepAlive.
//   keepAlive(on)  while on, every request is sent with fetch's keepalive flag, so a save started as the page
//                  is closing (pagehide) still reaches the server. Switch it off again on pageshow.
//   api.health()                              -> { ok, mode }
//   api.settings.get() / .update({ appName?, sampleData? })
//   api.stats(days = 14)                      -> the stats object
//   api.eraseAll()                            -> { erased: true }
//   api.thoughts.list()                       -> thought summaries, newest change first
//   api.thoughts.get(id)                      -> thought with layers
//   api.thoughts.create({ name, symbol?, layers?: [{ title, details, symbol }] })
//   api.thoughts.update(id, { name?, symbol?, coreReached? })
//   api.thoughts.remove(id)
//   api.thoughts.addLayer(id, { title?, details?, symbol? } = {})
//   api.thoughts.ofDay(day)                   -> thoughts started or worked on that local day
//   api.layers.update(id, { title?, details?, symbol?, isInsight? }) / .remove(id)
//   api.notes.get(day) / .save(day, { thinking?, willing? })
//   api.tasks.list() / .create(text) / .update(id, { text?, done? }) / .remove(id) / .clearDone()
//   api.subjects.list() / .create(name) / .update(id, { name?, status? }) / .logMinutes(id, minutes) / .remove(id)
//   api.readings.list() / .create({ title, author?, totalPages?, status? }) / .update(id, patch)
//                    / .logPages(id, pages) / .remove(id)
//   api.quotes.list() / .create({ text, author? }) / .update(id, { text?, author? }) / .remove(id)
//   exportUrl                                 -> href of the JSON download (for a link)

import { viewerTimeZone } from './util.js';

const BASE = '/api';
const UNREACHABLE = 'Can’t reach the server. Check that it’s running (npm start), then try again.';

let keepalive = false;
export const keepAlive = (on) => { keepalive = on; };

async function request(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      keepalive,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message ?? `The server answered ${response.status}.`);
  return data;
}

const get = (path) => request(path);
const post = (path, body = {}) => request(path, { method: 'POST', body });
const patch = (path, body) => request(path, { method: 'PATCH', body });
const put = (path, body) => request(path, { method: 'PUT', body });
const del = (path) => request(path, { method: 'DELETE' });
const tz = () => `tz=${encodeURIComponent(viewerTimeZone())}`;

export const exportUrl = `${BASE}/export`;

export const api = {
  health: () => get('/health'),
  stats: (days = 14) => get(`/stats?days=${days}&${tz()}`),
  eraseAll: () => post('/erase', { confirm: 'ERASE' }),
  settings: {
    get: () => get('/settings'),
    update: (changes) => patch('/settings', changes),
  },
  thoughts: {
    list: () => get('/thoughts'),
    get: (id) => get(`/thoughts/${id}`),
    create: (thought) => post('/thoughts', thought),
    update: (id, changes) => patch(`/thoughts/${id}`, changes),
    remove: (id) => del(`/thoughts/${id}`),
    addLayer: (id, layer = {}) => post(`/thoughts/${id}/layers`, layer),
    ofDay: (day) => get(`/thoughts-of-day?day=${encodeURIComponent(day)}&${tz()}`),
  },
  layers: {
    update: (id, changes) => patch(`/layers/${id}`, changes),
    remove: (id) => del(`/layers/${id}`),
  },
  notes: {
    get: (day) => get(`/notes/${day}`),
    save: (day, notes) => put(`/notes/${day}`, notes),
  },
  tasks: {
    list: () => get('/tasks'),
    create: (text) => post('/tasks', { text }),
    update: (id, changes) => patch(`/tasks/${id}`, changes),
    remove: (id) => del(`/tasks/${id}`),
    clearDone: () => post('/tasks/clear-done'),
  },
  subjects: {
    list: () => get('/subjects'),
    create: (name) => post('/subjects', { name }),
    update: (id, changes) => patch(`/subjects/${id}`, changes),
    logMinutes: (id, minutes) => post(`/subjects/${id}/log`, { minutes }),
    remove: (id) => del(`/subjects/${id}`),
  },
  readings: {
    list: () => get('/readings'),
    create: (reading) => post('/readings', reading),
    update: (id, changes) => patch(`/readings/${id}`, changes),
    logPages: (id, pages) => post(`/readings/${id}/log`, { pages }),
    remove: (id) => del(`/readings/${id}`),
  },
  quotes: {
    list: () => get('/quotes'),
    create: (quote) => post('/quotes', quote),
    update: (id, changes) => patch(`/quotes/${id}`, changes),
    remove: (id) => del(`/quotes/${id}`),
  },
};
