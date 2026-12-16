// What the demo does with data it finds in the browser: the owner's prototype stored the same key in another shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockApi } from '../demo/mock-api.js';
import { createStorage, KEY } from '../demo/storage.js';

const protoLayer = { id: 7, thoughtId: 3, depth: 1, title: 'Why', details: 'because', symbol: 'envy', isInsight: true, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z' };
const prototypeData = () => ({
  seq: { thoughts: 3, layers: 7, tasks: 2, subjects: 1, readings: 1, quotes: 1, events: 3 },
  settings: { app_name: 'My Mind', sample_data: '1' },
  thoughts: [{ id: 3, name: 'Old thought', symbol: 'envy', coreReached: true, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z' }],
  layers: [protoLayer],
  tasks: [{ id: 2, text: 'Call', done: false, position: 1, doneAt: null, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z' }],
  notes: [{ day: '2026-12-01', thinking: 'a day', updatedAt: '2026-12-01T10:00:00.000Z' }],
  weekNotes: [{ week: '2026-11-30', willing: 'a week', updatedAt: '2026-12-01T10:00:00.000Z' }],
  subjects: [{ id: 1, name: 'Latin', minutesTotal: 30, status: 'studying', createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z' }],
  readings: [{ id: 1, title: 'Walden', author: 'Thoreau', totalPages: 352, currentPage: 10, status: 'reading', finishedAt: null, createdAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z' }],
  quotes: [{ id: 1, text: 'Know thyself', author: 'Socrates' }],
  events: [{ id: 3, kind: 'thought_created', refId: 3, amount: 1, createdAt: '2026-12-01T09:00:00.000Z' }],
});

// A storage like the shim's: text in, parsed copy out, unreadable text handed back as it is.
function textStorage(text) {
  const s = {
    text, quarantined: [],
    load: () => { try { return JSON.parse(s.text); } catch { return s.text; } },
    save: (data) => { s.text = JSON.stringify(data); },
    quarantine: (value) => s.quarantined.push(value),
  };
  return s;
}
const call = (storage, path) => createMockApi(storage)('GET', path, {});

test('prototype-shaped data is converted, kept and saved back in the current shape', () => {
  const storage = textStorage(JSON.stringify(prototypeData()));
  const handle = createMockApi(storage);

  assert.deepEqual(handle('GET', '/api/settings', {}).body, { appName: 'My Mind', sampleData: true });
  const notes = handle('GET', '/api/notes/2026-12-02', {}).body;
  assert.equal(notes.thinking, ''); // another day of the same week: no day note, but the week's
  assert.equal(notes.willing, 'a week');
  assert.equal(handle('GET', '/api/notes/2026-12-01', {}).body.thinking, 'a day');
  assert.equal(handle('GET', '/api/thoughts/3', {}).body.layers[0].title, 'Why');
  assert.equal(handle('GET', '/api/tasks', {}).body[0].text, 'Call');
  assert.equal(handle('GET', '/api/subjects', {}).body[0].name, 'Latin');
  assert.equal(handle('GET', '/api/readings', {}).body[0].title, 'Walden');
  assert.equal(handle('GET', '/api/quotes', {}).body[0].author, 'Socrates');
  assert.equal(handle('GET', '/api/stats', { tz: 'UTC', days: '90' }).body.thoughts.coresReached, 1);
  assert.equal(handle('POST', '/api/thoughts', {}, { name: 'Next' }).body.id, 4); // ids carry on

  const saved = JSON.parse(storage.text);
  assert.deepEqual(saved.dayNotes, { '2026-12-01': { thinking: 'a day', updatedAt: '2026-12-01T10:00:00.000Z' } });
  assert.deepEqual(Object.keys(saved.weekNotes), ['2026-11-30']);
  assert.deepEqual(saved.settings, { appName: 'My Mind', sampleData: true });
  assert.equal('seq' in saved, false);
  assert.equal('id' in saved.events[0], false);
  assert.deepEqual(storage.quarantined, []);
});

test('a read of prototype data converts it in storage even when nothing is written', () => {
  const storage = textStorage(JSON.stringify(prototypeData()));
  call(storage, '/api/settings');
  assert.ok(Array.isArray(JSON.parse(storage.text).events));
  assert.equal(typeof JSON.parse(storage.text).dayNotes, 'object');
  assert.equal(Array.isArray(JSON.parse(storage.text).notes), false);
});

test('unreadable text is set aside, then the sample data is seeded', () => {
  const storage = textStorage('{not json');
  const res = call(storage, '/api/settings');
  assert.equal(res.status, 200);
  assert.deepEqual(storage.quarantined, ['{not json']);
  assert.equal(JSON.parse(storage.text).settings.sampleData, true);
});

test('stored data of an unknown shape is set aside, not overwritten', () => {
  const storage = textStorage(JSON.stringify({ thoughts: 'nope', notes: 5 }));
  assert.equal(call(storage, '/api/thoughts').status, 200);
  assert.deepEqual(storage.quarantined, [{ thoughts: 'nope', notes: 5 }]);
});

// A localStorage that holds strings and can be told to refuse keys.
const fakeLocalStorage = (refuse = () => false) => {
  const items = new Map();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (refuse(key)) throw new Error('QuotaExceededError');
      items.set(key, value);
    },
  };
};
const corruptKeys = (ls) => [...ls.items.keys()].filter((key) => key.startsWith(`${KEY}-corrupt-`));
const later = () => new Promise((resolve) => setTimeout(resolve, 5)); // the copy's key carries a millisecond stamp

test('a second corruption is kept beside the first, not over it', async () => {
  const ls = fakeLocalStorage();
  const handle = createMockApi(createStorage(ls, () => {}));
  ls.items.set(KEY, '{first');
  handle('GET', '/api/settings', {});
  await later();
  ls.items.set(KEY, '{second');
  handle('GET', '/api/settings', {});
  assert.deepEqual(corruptKeys(ls).map((key) => ls.items.get(key)).sort(), ['{first', '{second']);
});

test('when the unreadable data can’t be set aside, the seed is held in memory and never written over it', () => {
  const ls = fakeLocalStorage((key) => key.includes('-corrupt-'));
  let warned = 0;
  const handle = createMockApi(createStorage(ls, () => { warned += 1; }));
  ls.items.set(KEY, '{not json');
  assert.equal(handle('GET', '/api/settings', {}).status, 200);
  assert.equal(handle('POST', '/api/thoughts', {}, { name: 'Kept in memory' }).status, 201);
  assert.equal(ls.items.get(KEY), '{not json');
  assert.equal(handle('GET', '/api/thoughts', {}).body.some((t) => t.name === 'Kept in memory'), true);
  assert.equal(warned, 1);
});

test('with no usable localStorage (blocked site data) the demo runs from memory and warns once', () => {
  let warned = 0;
  const handle = createMockApi(createStorage(null, () => { warned += 1; }));
  assert.equal(handle('GET', '/api/settings', {}).status, 200);
  assert.equal(handle('POST', '/api/thoughts', {}, { name: 'Only in memory' }).status, 201);
  assert.equal(handle('GET', '/api/thoughts', {}).body.some((t) => t.name === 'Only in memory'), true);
  assert.equal(warned, 1);
});
