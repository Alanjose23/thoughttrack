// The API, answered in the browser for the static demo. It follows the server route by route (server/routes/*),
// reusing the server's input checks (server/validate.js) and the shared day maths, reading rules and sample data,
// and tests/api.test.js runs against both, so the two give the same statuses, messages, shapes and list orders.
//
// Exports
//   createMockApi(storage) -> handle(method, path, query, body) -> { status, body }
//       storage is { load() -> data | null, save(data), quarantine?(value) }. load() returns a copy, or null for a
//       first run (the sample data is then seeded). Data the owner's prototype stored (arrays of notes, snake_case
//       settings) is converted and saved back in this shape; anything else unreadable (load() may hand back the
//       raw text) goes to quarantine(value) before the sample data is seeded, so nothing is destroyed. handle saves
//       after every write that succeeded. path starts with /api; query is a plain object; body is the parsed JSON
//       (undefined when there is none).
//   emptyData()  a database with nothing in it (what the server has before it is seeded)
//   seedData(now) the first-run data: app name, quotes and the sample data
//
// Data is one object of plain lists named like the server's tables, each row in its API shape. Ids are the
// highest id plus one, as SQLite assigns them. Events are kept in the order they were logged.

import * as v from '../server/validate.js';
import { dayFormatter, summarizeActivity, weekStart } from '../shared/activity.js';
import { nextProgress } from '../shared/readings.js';
import { sampleData, STARTER_QUOTES } from '../shared/sample-data.js';

const nowIso = () => new Date().toISOString();
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const emptyData = () => ({
  settings: {}, thoughts: [], layers: [], tasks: [], dayNotes: {}, weekNotes: {}, subjects: [], readings: [], quotes: [], events: [],
});

export function seedData(now = new Date()) {
  const sample = sampleData(now);
  const db = emptyData();
  db.settings = { appName: sample.appName, sampleData: true };
  STARTER_QUOTES.forEach(([text, author], i) => db.quotes.push({ id: i + 1, text, author }));

  sample.thoughts.forEach((t, i) => db.thoughts.push({ id: i + 1, ...t }));
  sample.layers.forEach(({ thoughtIndex, ...l }, i) => db.layers.push({ id: i + 1, thoughtId: thoughtIndex + 1, ...l }));
  sample.tasks.forEach((t, i) => db.tasks.push({ id: i + 1, text: t.text, done: t.done, position: i + 1, doneAt: t.doneAt, createdAt: t.createdAt, updatedAt: t.doneAt ?? t.createdAt }));
  for (const n of sample.notes) db.dayNotes[n.day] = { thinking: n.thinking, updatedAt: n.updatedAt };
  for (const n of sample.weekNotes) db.weekNotes[n.week] = { willing: n.willing, updatedAt: n.updatedAt };
  sample.subjects.forEach((s, i) => db.subjects.push({ id: i + 1, ...s }));
  sample.readings.forEach((r, i) => db.readings.push({ id: i + 1, ...r }));
  const rows = { thought: db.thoughts, layer: db.layers, task: db.tasks, subject: db.subjects, reading: db.readings };
  for (const e of [...sample.events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    logEvent(db, e.kind, rows[e.type][e.index].id, e.amount, e.createdAt);
  }
  return db;
}

// The prototype kept notes as lists and settings as app_name / sample_data ('1' or '0'), with a seq counter.
// Other collections have the same fields as ours.
function fromPrototype(old) {
  const { settings, notes, weekNotes, seq, events, ...rest } = old;
  return {
    ...rest,
    settings: { appName: settings?.app_name, sampleData: settings?.sample_data === '1' },
    dayNotes: Object.fromEntries(notes.map(({ day, ...n }) => [day, n])),
    weekNotes: Object.fromEntries(weekNotes.map(({ week, ...n }) => [week, n])),
    events: events.map(({ id, ...e }) => e),
  };
}

// The database to work on: stored data in our shape, converted prototype data, or null when it is unusable.
function adopt(stored) {
  const old = stored?.notes !== undefined;
  const db = old && Array.isArray(stored.notes) && Array.isArray(stored.weekNotes) && Array.isArray(stored.events) ? fromPrototype(stored) : stored;
  const keys = Object.keys(emptyData());
  const plain = (x, array) => (array ? Array.isArray(x) : x !== null && typeof x === 'object' && !Array.isArray(x));
  const usable = plain(db) && keys.every((k) => plain(db[k], !['settings', 'dayNotes', 'weekNotes'].includes(k)));
  return usable ? { db, changed: old } : null;
}

// ---- shared helpers ---------------------------------------------------------------------------

const ok = (body) => ({ status: 200, body });
const created = (body) => ({ status: 201, body });
const noContent = () => ({ status: 204, body: null });

function insert(rows, fields) {
  const row = { id: rows.reduce((max, r) => Math.max(max, r.id), 0) + 1, ...fields };
  rows.push(row);
  return row;
}
const byId = (rows, id) => rows.find((r) => r.id === id);
const remove = (rows, row) => rows.splice(rows.indexOf(row), 1);
const newestFirst = (a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.id - a.id);

function logEvent(db, kind, refId, amount = 1, createdAt = nowIso()) {
  db.events.push({ kind, refId, amount, createdAt });
}
// Reversing an action removes the most recent matching event.
function undoEvent(db, kind, refId) {
  const i = db.events.findLastIndex((e) => e.kind === kind && e.refId === refId);
  if (i >= 0) db.events.splice(i, 1);
}

// ---- thoughts and layers ----------------------------------------------------------------------

const layersOf = (db, thoughtId) => db.layers.filter((l) => l.thoughtId === thoughtId).sort((a, b) => a.depth - b.depth);
const fullThought = (db, thought) => ({ ...thought, layers: layersOf(db, thought.id) });
const isExplored = (layer) => Boolean(layer.title.trim() || layer.details.trim());

function summarize(db, thought) {
  const layers = layersOf(db, thought.id);
  const layerSymbols = {};
  for (const layer of layers) if (layer.symbol) layerSymbols[layer.symbol] = (layerSymbols[layer.symbol] ?? 0) + 1;
  return {
    ...thought,
    layerSymbols,
    layerCount: layers.length,
    insightCount: layers.filter((l) => l.isInsight).length,
    exploredCount: layers.filter(isExplored).length,
  };
}

// A thought sits under its first layer's symbol, when that layer has one.
function followFirstLayer(db, thought) {
  const first = db.layers.find((l) => l.thoughtId === thought.id && l.depth === 1);
  if (first?.symbol) thought.symbol = first.symbol;
}

function insertLayer(db, thoughtId, depth, { title = '', details = '', symbol = null }, at) {
  const layer = insert(db.layers, { thoughtId, depth, title, details, symbol, isInsight: false, createdAt: at, updatedAt: at });
  logEvent(db, 'layer_added', layer.id, 1, at);
  return layer;
}

// prefix names the layer in messages when several are sent at once ("Layer 2 title ...").
const readLayerFields = (body, prefix) => ({
  title: v.text(body, 'title', { label: prefix ? `${prefix} title` : 'Title', max: 200 }),
  details: v.text(body, 'details', { label: prefix ? `${prefix} details` : 'Details', max: 20000, trim: false }),
  symbol: v.symbol(body),
});

const thoughtRoutes = {
  'GET /thoughts': ({ db }) => ok([...db.thoughts].sort(newestFirst).map((t) => summarize(db, t))),

  // Thoughts started that local day, or with a layer written or changed that day, latest activity first.
  'GET /thoughts-of-day': ({ db, query }) => {
    const day = v.date(query.day, 'day');
    const dayOf = dayFormatter(v.timeZone(query.tz));
    const activity = new Map(); // thought id -> { at, started }
    const note = (id, at, started = false) => {
      if (dayOf(at) !== day) return;
      const seen = activity.get(id);
      activity.set(id, { at: !seen || at > seen.at ? at : seen.at, started: started || (seen?.started ?? false) });
    };
    for (const t of db.thoughts) note(t.id, t.createdAt, true);
    for (const l of db.layers) {
      note(l.thoughtId, l.createdAt);
      note(l.thoughtId, l.updatedAt);
    }
    const list = db.thoughts.filter((t) => activity.has(t.id)).map((t) => {
      const { at, started } = activity.get(t.id);
      return { ...summarize(db, t), startedThatDay: started, lastActivityAt: at };
    });
    return ok(list.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || b.id - a.id));
  },

  'POST /thoughts': ({ db, body }) => {
    const name = v.text(body, 'name', { label: 'Name', required: true, max: 120 });
    const rawLayers = body?.layers ?? [];
    if (!Array.isArray(rawLayers) || rawLayers.length > 50 || rawLayers.some((l) => l === null || typeof l !== 'object')) {
      throw new v.HttpError(400, 'layers must be a list of up to 50 layers.');
    }
    const layers = rawLayers.map((layer, i) => readLayerFields(layer, `Layer ${i + 1}`));
    const symbol = v.symbol(body) ?? layers[0]?.symbol ?? null;

    const at = nowIso();
    const thought = insert(db.thoughts, { name, symbol, coreReached: false, createdAt: at, updatedAt: at });
    logEvent(db, 'thought_created', thought.id, 1, at);
    layers.forEach((layer, i) => insertLayer(db, thought.id, i + 1, layer, at));
    return created(fullThought(db, thought));
  },

  'GET /thoughts/:id': ({ db, params }) => ok(fullThought(db, v.found(byId(db.thoughts, v.idParam(params.id)), 'Thought'))),

  'PATCH /thoughts/:id': ({ db, params, body }) => {
    const thought = v.found(byId(db.thoughts, v.idParam(params.id)), 'Thought');
    const name = v.text(body, 'name', { label: 'Name', allowEmpty: false, max: 120 });
    const symbol = v.symbol(body);
    const coreReached = v.boolean(body, 'coreReached', { label: 'coreReached' });

    const at = nowIso();
    if (name !== undefined) thought.name = name;
    if (symbol !== undefined) thought.symbol = symbol;
    if (coreReached !== undefined && coreReached !== thought.coreReached) {
      thought.coreReached = coreReached;
      if (coreReached) logEvent(db, 'core_reached', thought.id, 1, at);
      else undoEvent(db, 'core_reached', thought.id);
    }
    thought.updatedAt = at;
    return ok(fullThought(db, thought));
  },

  // Layers go with the thought; the events stay.
  'DELETE /thoughts/:id': ({ db, params }) => {
    const thought = v.found(byId(db.thoughts, v.idParam(params.id)), 'Thought');
    remove(db.thoughts, thought);
    db.layers = db.layers.filter((l) => l.thoughtId !== thought.id);
    return noContent();
  },

  'POST /thoughts/:id/layers': ({ db, params, body }) => {
    const thought = v.found(byId(db.thoughts, v.idParam(params.id)), 'Thought');
    const fields = readLayerFields(body);

    const at = nowIso();
    const depth = layersOf(db, thought.id).length + 1;
    const layer = insertLayer(db, thought.id, depth, fields, at);
    if (depth === 1) followFirstLayer(db, thought);
    thought.updatedAt = at;
    return created(layer);
  },

  'PATCH /layers/:id': ({ db, params, body }) => {
    const layer = v.found(byId(db.layers, v.idParam(params.id)), 'Layer');
    const { title, details, symbol } = readLayerFields(body);
    const isInsight = v.boolean(body, 'isInsight', { label: 'isInsight' });

    const at = nowIso();
    if (title !== undefined) layer.title = title;
    if (details !== undefined) layer.details = details;
    if (symbol !== undefined) {
      layer.symbol = symbol;
      if (layer.depth === 1) followFirstLayer(db, byId(db.thoughts, layer.thoughtId));
    }
    if (isInsight !== undefined && isInsight !== layer.isInsight) {
      layer.isInsight = isInsight;
      if (isInsight) logEvent(db, 'insight_marked', layer.id, 1, at);
      else undoEvent(db, 'insight_marked', layer.id);
    }
    layer.updatedAt = at;
    byId(db.thoughts, layer.thoughtId).updatedAt = at;
    return ok(layer);
  },

  'DELETE /layers/:id': ({ db, params }) => {
    const layer = v.found(byId(db.layers, v.idParam(params.id)), 'Layer');
    const thought = byId(db.thoughts, layer.thoughtId);
    remove(db.layers, layer);
    // As on the server: ids are reused, so only events from this layer's life go.
    db.events = db.events.filter((e) => !(['layer_added', 'insight_marked'].includes(e.kind) && e.refId === layer.id && e.createdAt >= layer.createdAt));
    for (const deeper of db.layers) if (deeper.thoughtId === thought.id && deeper.depth > layer.depth) deeper.depth -= 1;
    if (layer.depth === 1) followFirstLayer(db, thought);
    thought.updatedAt = nowIso();
    return noContent();
  },
};

// ---- tasks ------------------------------------------------------------------------------------

const taskRoutes = {
  'GET /tasks': ({ db }) => ok([...db.tasks].sort((a, b) => a.position - b.position || a.id - b.id)),

  'POST /tasks': ({ db, body }) => {
    const text = v.text(body, 'text', { label: 'Task', required: true, max: 200 });
    const at = nowIso();
    const position = db.tasks.reduce((max, t) => Math.max(max, t.position), 0) + 1;
    return created(insert(db.tasks, { text, done: false, position, doneAt: null, createdAt: at, updatedAt: at }));
  },

  // Clearing keeps the events, so "done today" and the streak don't shrink.
  'POST /tasks/clear-done': ({ db }) => {
    const before = db.tasks.length;
    db.tasks = db.tasks.filter((t) => !t.done);
    return ok({ deleted: before - db.tasks.length });
  },

  'PATCH /tasks/:id': ({ db, params, body }) => {
    const task = v.found(byId(db.tasks, v.idParam(params.id)), 'Task');
    const text = v.text(body, 'text', { label: 'Task', allowEmpty: false, max: 200 });
    const done = v.boolean(body, 'done', { label: 'done' });

    const at = nowIso();
    if (text !== undefined) task.text = text;
    if (done !== undefined && done !== task.done) {
      task.done = done;
      task.doneAt = done ? at : null;
      if (done) logEvent(db, 'task_done', task.id, 1, at);
      else undoEvent(db, 'task_done', task.id);
    }
    task.updatedAt = at;
    return ok(task);
  },

  'DELETE /tasks/:id': ({ db, params }) => {
    remove(db.tasks, v.found(byId(db.tasks, v.idParam(params.id)), 'Task'));
    return noContent();
  },
};

// ---- notes ------------------------------------------------------------------------------------

function readNotes(db, day) {
  const week = weekStart(day);
  const thinking = db.dayNotes[day];
  const willing = db.weekNotes[week];
  return {
    day,
    thinking: thinking?.thinking ?? '',
    updatedAt: thinking?.updatedAt ?? null,
    week,
    willing: willing?.willing ?? '',
    willingUpdatedAt: willing?.updatedAt ?? null,
  };
}

const noteRoutes = {
  'GET /notes/:day': ({ db, params }) => ok(readNotes(db, v.date(params.day, 'day'))),

  'PUT /notes/:day': ({ db, params, body }) => {
    const day = v.date(params.day, 'day');
    const thinking = v.text(body, 'thinking', { label: 'Thinking note', max: 20000, trim: false });
    const willing = v.text(body, 'willing', { label: 'Willing note', max: 20000, trim: false });

    const at = nowIso();
    if (thinking !== undefined) db.dayNotes[day] = { thinking, updatedAt: at };
    if (willing !== undefined) db.weekNotes[weekStart(day)] = { willing, updatedAt: at };
    return ok(readNotes(db, day));
  },
};

// ---- subjects ---------------------------------------------------------------------------------

const subjectRoutes = {
  'GET /subjects': ({ db }) => {
    const studying = (s) => (s.status === 'studying' ? 0 : 1);
    return ok([...db.subjects].sort((a, b) => studying(a) - studying(b) || newestFirst(a, b)));
  },

  'POST /subjects': ({ db, body }) => {
    const name = v.text(body, 'name', { label: 'Subject', required: true, max: 120 });
    const at = nowIso();
    return created(insert(db.subjects, { name, minutesTotal: 0, status: 'studying', createdAt: at, updatedAt: at }));
  },

  'PATCH /subjects/:id': ({ db, params, body }) => {
    const subject = v.found(byId(db.subjects, v.idParam(params.id)), 'Subject');
    const name = v.text(body, 'name', { label: 'Subject', allowEmpty: false, max: 120 });
    const status = v.oneOf(body, 'status', ['studying', 'done'], { label: 'Status' });
    if (name !== undefined) subject.name = name;
    if (status !== undefined) subject.status = status;
    subject.updatedAt = nowIso();
    return ok(subject);
  },

  'POST /subjects/:id/log': ({ db, params, body }) => {
    const subject = v.found(byId(db.subjects, v.idParam(params.id)), 'Subject');
    const minutes = v.integer(body, 'minutes', { label: 'Minutes', required: true, min: 1, max: 1440 });
    const at = nowIso();
    subject.minutesTotal += minutes;
    subject.status = 'studying';
    subject.updatedAt = at;
    logEvent(db, 'study_logged', subject.id, minutes, at);
    return ok(subject);
  },

  // The events stay, so time already logged still counts.
  'DELETE /subjects/:id': ({ db, params }) => {
    remove(db.subjects, v.found(byId(db.subjects, v.idParam(params.id)), 'Subject'));
    return noContent();
  },
};

// ---- readings ---------------------------------------------------------------------------------

const STATUSES = ['to-read', 'reading', 'finished'];

// Applies a page and/or status change to a book and logs the events it implies.
function applyProgress(db, book, requested) {
  const at = nowIso();
  const next = nextProgress(book, requested, at);
  if (next.pagesRead !== 0) logEvent(db, 'pages_read', book.id, next.pagesRead, at);
  if (next.finished) logEvent(db, 'book_finished', book.id, 1, at);
  if (next.unfinished) undoEvent(db, 'book_finished', book.id);
  Object.assign(book, { currentPage: next.currentPage, status: next.status, finishedAt: next.finishedAt, updatedAt: at });
}

const readingRoutes = {
  'GET /readings': ({ db }) => ok([...db.readings].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || newestFirst(a, b))),

  'POST /readings': ({ db, body }) => {
    const title = v.text(body, 'title', { label: 'Title', required: true, max: 200 });
    const author = v.text(body, 'author', { label: 'Author', max: 120 }) ?? '';
    const totalPages = v.integer(body, 'totalPages', { label: 'Total pages', nullable: true, min: 1, max: 20000 }) ?? null;
    const status = v.oneOf(body, 'status', ['to-read', 'reading'], { label: 'Status' }) ?? 'reading';
    const at = nowIso();
    return created(insert(db.readings, { title, author, totalPages, currentPage: 0, status, finishedAt: null, createdAt: at, updatedAt: at }));
  },

  'PATCH /readings/:id': ({ db, params, body }) => {
    const book = v.found(byId(db.readings, v.idParam(params.id)), 'Book');
    const title = v.text(body, 'title', { label: 'Title', allowEmpty: false, max: 200 });
    const author = v.text(body, 'author', { label: 'Author', max: 120 });
    const totalPages = v.integer(body, 'totalPages', { label: 'Total pages', nullable: true, min: 1, max: 20000 });
    const currentPage = v.integer(body, 'currentPage', { label: 'Current page', min: 0, max: 20000 });
    const status = v.oneOf(body, 'status', STATUSES, { label: 'Status' });

    if (title !== undefined) book.title = title;
    if (author !== undefined) book.author = author;
    if (totalPages !== undefined) book.totalPages = totalPages;
    applyProgress(db, book, { currentPage, status });
    return ok(book);
  },

  'POST /readings/:id/log': ({ db, params, body }) => {
    const book = v.found(byId(db.readings, v.idParam(params.id)), 'Book');
    const pages = v.integer(body, 'pages', { label: 'Pages', required: true, min: 1, max: 5000 });
    applyProgress(db, book, { currentPage: book.currentPage + pages });
    return ok(book);
  },

  // The events stay, so pages already logged still count.
  'DELETE /readings/:id': ({ db, params }) => {
    remove(db.readings, v.found(byId(db.readings, v.idParam(params.id)), 'Book'));
    return noContent();
  },
};

// ---- quotes -----------------------------------------------------------------------------------

const quoteRoutes = {
  'GET /quotes': ({ db }) => ok([...db.quotes].sort((a, b) => a.id - b.id)),

  'POST /quotes': ({ db, body }) => {
    const text = v.text(body, 'text', { label: 'Quote', required: true, max: 400 });
    const author = v.text(body, 'author', { label: 'Author', max: 120 }) ?? '';
    return created(insert(db.quotes, { text, author }));
  },

  'PATCH /quotes/:id': ({ db, params, body }) => {
    const quote = v.found(byId(db.quotes, v.idParam(params.id)), 'Quote');
    const text = v.text(body, 'text', { label: 'Quote', allowEmpty: false, max: 400 });
    const author = v.text(body, 'author', { label: 'Author', max: 120 });
    if (text !== undefined) quote.text = text;
    if (author !== undefined) quote.author = author;
    return ok(quote);
  },

  'DELETE /quotes/:id': ({ db, params }) => {
    remove(db.quotes, v.found(byId(db.quotes, v.idParam(params.id)), 'Quote'));
    return noContent();
  },
};

// ---- settings, stats, erase -------------------------------------------------------------------

const readSettings = (db) => ({ appName: db.settings.appName ?? 'Inward', sampleData: db.settings.sampleData === true });

const settingsRoutes = {
  'GET /settings': ({ db }) => ok(readSettings(db)),

  'PATCH /settings': ({ db, body }) => {
    const appName = v.text(body, 'appName', { label: 'App name', allowEmpty: false, max: 40 });
    const sampleDataFlag = v.boolean(body, 'sampleData', { label: 'sampleData' });
    if (appName !== undefined) db.settings.appName = appName;
    if (sampleDataFlag !== undefined) db.settings.sampleData = sampleDataFlag;
    return ok(readSettings(db));
  },
};

const statsRoutes = {
  'GET /stats': ({ db, query }) => {
    const days = v.integer(query, 'days', { min: 1, max: 90 }) ?? 14;
    const tz = v.timeZone(query.tz);
    const now = new Date();
    const { today, activity, streak, weekSum } = summarizeActivity(db.events, { tz, days, now });
    const dayOf = dayFormatter(tz);

    // The deepest thought: most layers, then the latest change, then the highest id.
    const deepest = db.thoughts
      .map((t) => ({ thought: t, depth: layersOf(db, t.id).length }))
      .filter((d) => d.depth > 0)
      .sort((a, b) => b.depth - a.depth || newestFirst(a.thought, b.thought))[0];
    const readingCount = (status) => db.readings.filter((r) => r.status === status).length;

    return ok({
      today,
      thoughts: {
        total: db.thoughts.length,
        newThisWeek: db.thoughts.filter((t) => t.createdAt >= new Date(now - WEEK_MS).toISOString()).length,
        coresReached: db.thoughts.filter((t) => t.coreReached).length,
      },
      layers: {
        total: db.layers.length,
        averageDepth: db.thoughts.length ? Math.round((db.layers.length / db.thoughts.length) * 10) / 10 : 0,
        deepest: deepest ? { thoughtId: deepest.thought.id, name: deepest.thought.name, depth: deepest.depth } : null,
      },
      insights: { total: db.layers.filter((l) => l.isInsight).length },
      tasks: {
        doneToday: db.events.filter((e) => e.kind === 'task_done' && dayOf(e.createdAt) === today).length,
        open: db.tasks.filter((t) => !t.done).length,
      },
      study: { minutesThisWeek: weekSum('study_logged'), subjects: db.subjects.filter((s) => s.status === 'studying').length },
      reading: {
        pagesThisWeek: weekSum('pages_read'),
        pagesTotal: db.readings.reduce((sum, r) => sum + r.currentPage, 0),
        booksFinished: readingCount('finished'),
        inProgress: readingCount('reading'),
      },
      streak,
      activity,
    });
  },
};

const dataRoutes = {
  // Erasing keeps the app name and the quotes. /api/export is not offered in the demo.
  'POST /erase': ({ db, body }) => {
    if (body?.confirm !== 'ERASE') throw new v.HttpError(400, 'Send { "confirm": "ERASE" } to delete all entries.');
    Object.assign(db, emptyData(), { quotes: db.quotes, settings: { appName: db.settings.appName } });
    return ok({ erased: true });
  },
};

// ---- routing ----------------------------------------------------------------------------------

const routes = Object.entries({
  ...thoughtRoutes, ...taskRoutes, ...noteRoutes, ...subjectRoutes, ...readingRoutes, ...quoteRoutes, ...settingsRoutes, ...statsRoutes, ...dataRoutes,
}).map(([key, run]) => {
  const [method, pattern] = key.split(' ');
  const names = [];
  const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, name) => (names.push(name), '([^/]+)'))}/?$`);
  return { method, regex, names, run };
});

const error = (status, message) => ({ status, body: { error: { message } } });

export function createMockApi(storage) {
  return function handle(method, path, query = {}, body) {
    const route = path.replace(/^\/api/, '');
    if (route === '/health' && method === 'GET') return ok({ ok: true, mode: 'demo' });

    for (const { method: m, regex, names, run } of routes) {
      const match = m === method && regex.exec(route);
      if (!match) continue;
      try {
        const params = Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(match[i + 1])]));
        const stored = storage.load();
        const adopted = stored === null ? null : adopt(stored);
        if (stored !== null && !adopted) storage.quarantine?.(stored);
        const db = adopted?.db ?? seedData();
        const result = run({ db, params, query, body });
        if (method !== 'GET' || !adopted || adopted.changed) storage.save(db); // a first run keeps its seed
        return result;
      } catch (e) {
        if (e instanceof v.HttpError) return error(e.status, e.message);
        console.error(e);
        return error(500, 'Something went wrong on the server. Check the terminal for details.');
      }
    }
    return error(404, 'No such API route.');
  };
}
