import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDatabase } from '../server/db.js';
import { seedIfNew } from '../server/seed.js';
import { isDemo, startBackend } from './helpers.js';

let server;
let request;
before(async () => {
  server = await startBackend();
  request = server.request;
});
after(() => server.close());

const newThought = async (body) => (await request('POST', '/api/thoughts', body)).body;
const depths = (thought) => thought.layers.map((layer) => [layer.depth, layer.title]);

test('health reports the mode and unknown API routes are a JSON 404', async () => {
  assert.deepEqual((await request('GET', '/api/health')).body, { ok: true, mode: isDemo ? 'demo' : 'server' });
  const missing = await request('GET', '/api/nope');
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { error: { message: 'No such API route.' } });
});

test('a new thought is a seed and each layer takes the next depth', async () => {
  const created = await request('POST', '/api/thoughts', { name: 'A seed' });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.layers, []);
  assert.equal(created.body.symbol, null);
  assert.equal(created.body.coreReached, false);

  const id = created.body.id;
  for (const title of ['one', 'two', 'three']) {
    const layer = await request('POST', `/api/thoughts/${id}/layers`, { title });
    assert.equal(layer.status, 201);
  }
  const thought = (await request('GET', `/api/thoughts/${id}`)).body;
  assert.deepEqual(depths(thought), [[1, 'one'], [2, 'two'], [3, 'three']]);
});

test('deleting a middle layer moves deeper layers up', async () => {
  const thought = await newThought({ name: 'Shrinking', layers: [{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }] });
  const [, second] = thought.layers;
  assert.equal((await request('DELETE', `/api/layers/${second.id}`)).status, 204);
  const after = (await request('GET', `/api/thoughts/${thought.id}`)).body;
  assert.deepEqual(depths(after), [[1, 'a'], [2, 'c'], [3, 'd']]);
  // the next layer lands below the last one, not on top of it
  const added = (await request('POST', `/api/thoughts/${thought.id}/layers`, { title: 'e' })).body;
  assert.equal(added.depth, 4);
});

test('deleting a layer whose id was reused keeps the deleted thought\u2019s history', async () => {
  const todayCount = async () => (await stats()).activity.at(-1).count;
  const old = await newThought({ name: 'Gone', layers: [{ title: 'old' }] });
  await request('DELETE', `/api/thoughts/${old.id}`);
  const afterOld = await todayCount();
  await new Promise((resolve) => setTimeout(resolve, 5)); // the new layer must be created later than the old events
  const fresh = await newThought({ name: 'Fresh', layers: [{ title: 'new' }] });
  assert.equal(fresh.layers[0].id, old.layers[0].id); // ids are reused once the newest rows are gone
  await request('DELETE', `/api/layers/${fresh.layers[0].id}`);
  assert.equal(await todayCount(), afterOld + 1); // only thought_created for the fresh thought; the old layer_added survives
});

test('a thought can be created with layers in one call and shrink back to a seed', async () => {
  const thought = await newThought({ name: 'Built at once', layers: [{ title: 'x', details: 'more' }, { title: 'y' }] });
  assert.deepEqual(depths(thought), [[1, 'x'], [2, 'y']]);
  assert.equal(thought.layers[0].details, 'more');
  for (const layer of thought.layers) assert.equal((await request('DELETE', `/api/layers/${layer.id}`)).status, 204);
  const seed = (await request('GET', `/api/thoughts/${thought.id}`)).body;
  assert.deepEqual(seed.layers, []);
  const row = (await request('GET', '/api/thoughts')).body.find((t) => t.id === thought.id);
  assert.equal(row.layerCount, 0);
});

test('creating a thought with a first layer returns the layer’s id; isInsight is set afterwards', async () => {
  const thought = await newThought({ name: 'First save', layers: [{ title: 'Why', symbol: 'envy', isInsight: true }] });
  const [layer] = thought.layers;
  assert.equal(typeof layer.id, 'number');
  assert.equal(layer.isInsight, false); // the create call ignores it, so the page follows up with a PATCH
  assert.equal((await request('PATCH', `/api/layers/${layer.id}`, { isInsight: true })).body.isInsight, true);
});

test('each layer keeps its own symbol and the list reports layerSymbols', async () => {
  const thought = await newThought({
    name: 'Toad, goat, snake',
    layers: [{ title: 'one', symbol: 'avarice' }, { title: 'two', symbol: 'lust' }, { title: 'three', symbol: 'envy' }, { title: 'four', symbol: 'lust' }, { title: 'five' }],
  });
  assert.equal(thought.symbol, 'avarice'); // defaults to layer 1's
  assert.deepEqual(thought.layers.map((l) => l.symbol), ['avarice', 'lust', 'envy', 'lust', null]);

  const row = (await request('GET', '/api/thoughts')).body.find((t) => t.id === thought.id);
  assert.deepEqual(row.layerSymbols, { avarice: 1, lust: 2, envy: 1 });
  assert.equal(row.layerCount, 5);
  assert.equal(row.exploredCount, 5);
});

test('an explicit thought symbol wins over layer 1, and layers can be empty', async () => {
  const thought = await newThought({ name: 'Explicit', symbol: 'pride', layers: [{ symbol: 'wrath' }] });
  assert.equal(thought.symbol, 'pride');
  const row = (await request('GET', '/api/thoughts')).body.find((t) => t.id === thought.id);
  assert.equal(row.exploredCount, 0);
  assert.equal(row.layerCount, 1);
});

test('changing layer 1’s symbol moves the thought; other layers leave it alone', async () => {
  const thought = await newThought({ name: 'Movable', layers: [{ symbol: 'sloth' }, { symbol: 'envy' }] });
  const [first, second] = thought.layers;
  await request('PATCH', `/api/layers/${second.id}`, { symbol: 'pride' });
  assert.equal((await request('GET', `/api/thoughts/${thought.id}`)).body.symbol, 'sloth');
  const patched = await request('PATCH', `/api/layers/${first.id}`, { symbol: 'gluttony' });
  assert.equal(patched.body.symbol, 'gluttony');
  assert.equal((await request('GET', `/api/thoughts/${thought.id}`)).body.symbol, 'gluttony');
});

test('deleting layer 1 makes the thought follow the new first layer', async () => {
  const thought = await newThought({ name: 'Following', layers: [{ symbol: 'wrath' }, { symbol: 'lust' }, { symbol: 'pride' }] });
  await request('DELETE', `/api/layers/${thought.layers[0].id}`);
  const after = (await request('GET', `/api/thoughts/${thought.id}`)).body;
  assert.equal(after.symbol, 'lust');
  assert.deepEqual(after.layers.map((l) => [l.depth, l.symbol]), [[1, 'lust'], [2, 'pride']]);
});

test('a first layer added to a seed gives the thought its symbol', async () => {
  const seed = await newThought({ name: 'Late start' });
  await request('POST', `/api/thoughts/${seed.id}/layers`, { symbol: 'envy' });
  assert.equal((await request('GET', `/api/thoughts/${seed.id}`)).body.symbol, 'envy');
});

test('an unknown symbol is a 400 everywhere a symbol is accepted', async () => {
  const message = 'Symbol must be one of: avarice, envy, wrath, sloth, gluttony, lust, pride.';
  const thought = await newThought({ name: 'Symbols', layers: [{ title: 'x' }] });
  const attempts = [
    request('POST', '/api/thoughts', { name: 'Bad', symbol: 'joy' }),
    request('POST', '/api/thoughts', { name: 'Bad', layers: [{ symbol: 'joy' }] }),
    request('PATCH', `/api/thoughts/${thought.id}`, { symbol: 'joy' }),
    request('POST', `/api/thoughts/${thought.id}/layers`, { symbol: 'joy' }),
    request('PATCH', `/api/layers/${thought.layers[0].id}`, { symbol: 'joy' }),
  ];
  for (const result of await Promise.all(attempts)) {
    assert.equal(result.status, 400);
    assert.equal(result.body.error.message, message);
  }
});

test('bad input gets a readable 400', async () => {
  const thought = await newThought({ name: 'Valid', layers: [{ title: 'x' }] });
  const cases = [
    [['POST', '/api/thoughts', {}], 'Name is required.'],
    [['POST', '/api/thoughts', { name: 5 }], 'Name must be text.'],
    [['POST', '/api/thoughts', { name: '   ' }], "Name can't be empty."],
    [['POST', '/api/thoughts', { name: 'x'.repeat(121) }], 'Name must be 120 characters or fewer.'],
    [['POST', '/api/thoughts', { name: 'ok', layers: 'nope' }], 'layers must be a list of up to 50 layers.'],
    [['POST', '/api/thoughts', { name: 'ok', layers: Array.from({ length: 51 }, () => ({})) }], 'layers must be a list of up to 50 layers.'],
    [['POST', '/api/thoughts', { name: 'ok', layers: [{ title: 'fine' }, { title: 7 }] }], 'Layer 2 title must be text.'],
    [['PATCH', `/api/thoughts/${thought.id}`, { name: '' }], "Name can't be empty."],
    [['PATCH', `/api/thoughts/${thought.id}`, { coreReached: 'yes' }], 'coreReached must be true or false.'],
    [['POST', `/api/thoughts/${thought.id}/layers`, { title: 'x'.repeat(201) }], 'Title must be 200 characters or fewer.'],
    [['POST', `/api/thoughts/${thought.id}/layers`, { details: 'x'.repeat(20001) }], 'Details must be 20000 characters or fewer.'],
    [['PATCH', `/api/layers/${thought.layers[0].id}`, { isInsight: 1 }], 'isInsight must be true or false.'],
  ];
  for (const [[method, path, body], message] of cases) {
    const result = await request(method, path, body);
    assert.equal(result.status, 400, `${method} ${path} ${JSON.stringify(body).slice(0, 40)}`);
    assert.deepEqual(result.body, { error: { message } });
  }
  // nothing was created by the failed calls
  const names = (await request('GET', '/api/thoughts')).body.map((t) => t.name);
  assert.ok(!names.includes('ok'));
});

test('layer text keeps its spacing but the name is trimmed', async () => {
  const thought = await newThought({ name: '  Padded  ', layers: [{ title: '  t  ', details: '  line one\n\n  line two  ' }] });
  assert.equal(thought.name, 'Padded');
  assert.equal(thought.layers[0].title, 't');
  assert.equal(thought.layers[0].details, '  line one\n\n  line two  ');
});

test('a missing thought or layer is a 404', async () => {
  const thoughtMessage = { error: { message: 'Thought not found.' } };
  for (const [method, path] of [
    ['GET', '/api/thoughts/99999'],
    ['PATCH', '/api/thoughts/99999'],
    ['DELETE', '/api/thoughts/99999'],
    ['POST', '/api/thoughts/99999/layers'],
    ['GET', '/api/thoughts/abc'],
  ]) {
    const result = await request(method, path, method === 'GET' || method === 'DELETE' ? undefined : {});
    assert.equal(result.status, 404, `${method} ${path}`);
    assert.deepEqual(result.body, thoughtMessage);
  }
  for (const method of ['PATCH', 'DELETE']) {
    const result = await request(method, '/api/layers/99999', method === 'PATCH' ? {} : undefined);
    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { error: { message: 'Layer not found.' } });
  }
});

test('deleting a thought removes its layers', async () => {
  const thought = await newThought({ name: 'Doomed', layers: [{ title: 'x' }] });
  assert.equal((await request('DELETE', `/api/thoughts/${thought.id}`)).status, 204);
  assert.equal((await request('GET', `/api/thoughts/${thought.id}`)).status, 404);
  assert.equal((await request('PATCH', `/api/layers/${thought.layers[0].id}`, { title: 'y' })).status, 404);
});

test('the list is newest change first and every write bumps the thought', async () => {
  const older = await newThought({ name: 'Older', layers: [{ title: 'x' }] });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const newer = await newThought({ name: 'Newer' });
  const order = async () => (await request('GET', '/api/thoughts')).body.map((t) => t.id);
  assert.deepEqual((await order()).slice(0, 2), [newer.id, older.id]);

  await new Promise((resolve) => setTimeout(resolve, 5));
  await request('PATCH', `/api/layers/${older.layers[0].id}`, { title: 'edited' });
  assert.deepEqual((await order()).slice(0, 2), [older.id, newer.id]);

  await new Promise((resolve) => setTimeout(resolve, 5));
  await request('POST', `/api/thoughts/${newer.id}/layers`, { title: 'deeper' });
  assert.deepEqual((await order()).slice(0, 2), [newer.id, older.id]);

  await new Promise((resolve) => setTimeout(resolve, 5));
  await request('DELETE', `/api/layers/${older.layers[0].id}`);
  assert.deepEqual((await order()).slice(0, 2), [older.id, newer.id]);

  await new Promise((resolve) => setTimeout(resolve, 5));
  await request('PATCH', `/api/thoughts/${newer.id}`, { name: 'Renamed' });
  const list = (await request('GET', '/api/thoughts')).body;
  assert.deepEqual(list.slice(0, 2).map((t) => t.name), ['Renamed', 'Older']);
});

test('insight and core toggles show in the list and undo cleanly', async () => {
  const thought = await newThought({ name: 'Deep', layers: [{ title: 'a' }, { title: 'b' }] });
  const [first, second] = thought.layers;
  await request('PATCH', `/api/layers/${second.id}`, { isInsight: true });
  await request('PATCH', `/api/layers/${second.id}`, { isInsight: true }); // repeating changes nothing
  await request('PATCH', `/api/layers/${first.id}`, { isInsight: true });
  const core = await request('PATCH', `/api/thoughts/${thought.id}`, { coreReached: true });
  assert.equal(core.body.coreReached, true);

  const row = () => request('GET', '/api/thoughts').then((r) => r.body.find((t) => t.id === thought.id));
  assert.equal((await row()).insightCount, 2);
  assert.equal((await row()).coreReached, true);

  await request('PATCH', `/api/layers/${first.id}`, { isInsight: false });
  await request('PATCH', `/api/thoughts/${thought.id}`, { coreReached: false });
  assert.equal((await row()).insightCount, 1);
  assert.equal((await row()).coreReached, false);
});

test('exploredCount counts only layers with a title or details', async () => {
  const thought = await newThought({ name: 'Mixed', layers: [{ title: 'has a title' }, {}, { details: 'only details' }, { title: '   ' }] });
  const row = (await request('GET', '/api/thoughts')).body.find((t) => t.id === thought.id);
  assert.equal(row.layerCount, 4);
  assert.equal(row.exploredCount, 2);
});

// ---- tasks, notes, subjects, readings, quotes, settings, numbers, export and erase ----

const stats = async (query = '?tz=UTC') => (await request('GET', `/api/stats${query}`)).body;
const todayUtc = () => new Date().toISOString().slice(0, 10);
const rejects = async (method, path, body, status, message) => {
  const result = await request(method, path, body);
  assert.equal(result.status, status, `${method} ${path}`);
  assert.deepEqual(result.body, { error: { message } });
};

test('insights and the core show up in the list and the numbers', async () => {
  const before = await stats();
  const thought = await newThought({ name: 'Counted', layers: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] });
  await request('PATCH', `/api/layers/${thought.layers[1].id}`, { isInsight: true });
  await request('PATCH', `/api/thoughts/${thought.id}`, { coreReached: true });

  const after = await stats();
  assert.equal(after.thoughts.total, before.thoughts.total + 1);
  assert.equal(after.thoughts.newThisWeek, before.thoughts.newThisWeek + 1);
  assert.equal(after.thoughts.coresReached, before.thoughts.coresReached + 1);
  assert.equal(after.layers.total, before.layers.total + 3);
  assert.equal(after.insights.total, before.insights.total + 1);
  assert.equal(after.layers.deepest.depth >= 3, true);

  await request('PATCH', `/api/layers/${thought.layers[1].id}`, { isInsight: false });
  await request('PATCH', `/api/thoughts/${thought.id}`, { coreReached: false });
  const undone = await stats();
  assert.equal(undone.insights.total, before.insights.total);
  assert.equal(undone.thoughts.coresReached, before.thoughts.coresReached);
});

test('stats has the documented shape, checks days and falls back to UTC for a bad time zone', async () => {
  const body = await stats('?tz=Europe/London&days=3');
  assert.deepEqual(Object.keys(body), ['today', 'thoughts', 'layers', 'insights', 'tasks', 'study', 'reading', 'streak', 'activity']);
  assert.deepEqual(Object.keys(body.layers.deepest), ['thoughtId', 'name', 'depth']);
  assert.equal(body.activity.length, 3);
  assert.equal(body.activity.at(-1).day, body.today);
  assert.equal((await stats('?tz=Nowhere/Land')).today, todayUtc());
  assert.equal((await stats('')).today, todayUtc());
  for (const days of ['0', '91', 'abc', '2.5']) {
    await rejects('GET', `/api/stats?days=${days}`, undefined, 400, 'days must be a whole number from 1 to 90.');
  }
});

test('tasks are ordered by position; ticking and un-ticking changes done today; clearing keeps the history', async () => {
  const before = await stats();
  const first = (await request('POST', '/api/tasks', { text: '  Walk  ' })).body;
  const second = (await request('POST', '/api/tasks', { text: 'Read' })).body;
  assert.equal(first.text, 'Walk');
  assert.equal(first.done, false);
  assert.equal(second.position, first.position + 1);
  assert.deepEqual((await request('GET', '/api/tasks')).body.slice(-2).map((t) => t.id), [first.id, second.id]);
  assert.equal((await stats()).tasks.open, before.tasks.open + 2);

  const ticked = (await request('PATCH', `/api/tasks/${first.id}`, { done: true })).body;
  assert.equal(ticked.done, true);
  assert.ok(ticked.doneAt);
  await request('PATCH', `/api/tasks/${first.id}`, { done: true }); // ticking twice counts once
  const afterTick = await stats();
  assert.equal(afterTick.tasks.doneToday, before.tasks.doneToday + 1);
  assert.equal(afterTick.tasks.open, before.tasks.open + 1);

  const unticked = (await request('PATCH', `/api/tasks/${first.id}`, { done: false })).body;
  assert.equal(unticked.doneAt, null);
  assert.equal((await stats()).tasks.doneToday, before.tasks.doneToday);

  await request('PATCH', `/api/tasks/${first.id}`, { done: true });
  const cleared = await request('POST', '/api/tasks/clear-done');
  assert.equal(cleared.status, 200);
  assert.ok(cleared.body.deleted >= 1);
  const ids = (await request('GET', '/api/tasks')).body.map((t) => t.id);
  assert.ok(!ids.includes(first.id) && ids.includes(second.id));
  assert.equal((await stats()).tasks.doneToday, before.tasks.doneToday + 1); // the event survives
  assert.equal((await request('DELETE', `/api/tasks/${second.id}`)).status, 204);
});

test('task input is checked', async () => {
  const task = (await request('POST', '/api/tasks', { text: 'Keep' })).body;
  await rejects('POST', '/api/tasks', {}, 400, 'Task is required.');
  await rejects('POST', '/api/tasks', { text: 'x'.repeat(201) }, 400, 'Task must be 200 characters or fewer.');
  await rejects('PATCH', `/api/tasks/${task.id}`, { text: ' ' }, 400, "Task can't be empty.");
  await rejects('PATCH', `/api/tasks/${task.id}`, { done: 'yes' }, 400, 'done must be true or false.');
  await rejects('PATCH', '/api/tasks/99999', {}, 404, 'Task not found.');
  await rejects('DELETE', '/api/tasks/99999', undefined, 404, 'Task not found.');
  assert.equal((await request('PATCH', `/api/tasks/${task.id}`, { text: 'Kept' })).body.text, 'Kept');
});

test('Thinking is kept per day and Willing per week, and a malformed day is a 400', async () => {
  const empty = (await request('GET', '/api/notes/2026-11-18')).body; // a Wednesday
  assert.deepEqual(empty, { day: '2026-11-18', thinking: '', updatedAt: null, week: '2026-11-16', willing: '', willingUpdatedAt: null });

  const saved = await request('PUT', '/api/notes/2026-11-18', { thinking: '  Wednesday thoughts\n', willing: 'This week I will' });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.thinking, '  Wednesday thoughts\n'); // not trimmed
  assert.ok(saved.body.updatedAt && saved.body.willingUpdatedAt);

  const sameWeek = (await request('GET', '/api/notes/2026-11-22')).body; // the Sunday
  assert.equal(sameWeek.thinking, '');
  assert.equal(sameWeek.willing, 'This week I will');
  assert.equal((await request('GET', '/api/notes/2026-11-23')).body.willing, ''); // next Monday

  await request('PUT', '/api/notes/2026-11-18', { thinking: 'Only thinking changes' });
  const kept = (await request('GET', '/api/notes/2026-11-18')).body;
  assert.equal(kept.thinking, 'Only thinking changes');
  assert.equal(kept.willing, 'This week I will');

  const message = 'day must be a date like 2026-11-17.';
  await rejects('GET', '/api/notes/yesterday', undefined, 400, message);
  await rejects('GET', '/api/notes/2026-02-31', undefined, 400, message);
  await rejects('PUT', '/api/notes/2026-13-45', { thinking: 'x' }, 400, message);
  await rejects('PUT', '/api/notes/2026-11-18', { thinking: 'x'.repeat(20001) }, 400, 'Thinking note must be 20000 characters or fewer.');
  await rejects('PUT', '/api/notes/2026-11-18', { willing: 5 }, 400, 'Willing note must be text.');
});

test('study minutes add up per subject and in the numbers', async () => {
  const before = await stats();
  const first = (await request('POST', '/api/subjects', { name: 'Latin' })).body;
  const second = (await request('POST', '/api/subjects', { name: 'Botany' })).body;
  assert.deepEqual([first.minutesTotal, first.status], [0, 'studying']);

  await request('POST', `/api/subjects/${first.id}/log`, { minutes: 15 });
  await request('POST', `/api/subjects/${first.id}/log`, { minutes: '45' });
  const logged = await request('POST', `/api/subjects/${second.id}/log`, { minutes: 30 });
  assert.equal(logged.status, 200);
  assert.equal(logged.body.minutesTotal, 30);
  const byId = async (id) => (await request('GET', '/api/subjects')).body.find((s) => s.id === id);
  assert.equal((await byId(first.id)).minutesTotal, 60);
  assert.equal((await stats()).study.minutesThisWeek, before.study.minutesThisWeek + 90);

  // finished subjects sink below studying ones, and logging time brings one back
  await request('PATCH', `/api/subjects/${first.id}`, { status: 'done', name: 'Latin II' });
  let list = (await request('GET', '/api/subjects')).body;
  assert.ok(list.findIndex((s) => s.id === second.id) < list.findIndex((s) => s.id === first.id));
  assert.equal((await stats()).study.subjects, before.study.subjects + 1);
  await request('POST', `/api/subjects/${first.id}/log`, { minutes: 5 });
  list = (await request('GET', '/api/subjects')).body;
  assert.equal(list[0].id, first.id); // studying again, and the most recently changed
  assert.equal(list[0].status, 'studying');

  assert.equal((await request('DELETE', `/api/subjects/${first.id}`)).status, 204);
  assert.equal((await stats()).study.minutesThisWeek, before.study.minutesThisWeek + 95); // logged time still counts
});

test('subject input is checked', async () => {
  const subject = (await request('POST', '/api/subjects', { name: 'Checked' })).body;
  const range = 'Minutes must be a whole number from 1 to 1440.';
  await rejects('POST', '/api/subjects', {}, 400, 'Subject is required.');
  await rejects('POST', '/api/subjects', { name: 'x'.repeat(121) }, 400, 'Subject must be 120 characters or fewer.');
  await rejects('PATCH', `/api/subjects/${subject.id}`, { name: '' }, 400, "Subject can't be empty.");
  await rejects('PATCH', `/api/subjects/${subject.id}`, { status: 'paused' }, 400, 'Status must be one of: studying, done.');
  await rejects('POST', `/api/subjects/${subject.id}/log`, {}, 400, 'Minutes is required.');
  await rejects('POST', `/api/subjects/${subject.id}/log`, { minutes: 0 }, 400, range);
  await rejects('POST', `/api/subjects/${subject.id}/log`, { minutes: 1441 }, 400, range);
  await rejects('POST', `/api/subjects/${subject.id}/log`, { minutes: 1.5 }, 400, range);
  await rejects('POST', '/api/subjects/99999/log', { minutes: 5 }, 404, 'Subject not found.');
  await rejects('DELETE', '/api/subjects/99999', undefined, 404, 'Subject not found.');
});

test('logging pages tracks progress and finishes the book at the last page', async () => {
  const before = await stats();
  const book = (await request('POST', '/api/readings', { title: 'Short book', author: 'A. Writer', totalPages: 100 })).body;
  assert.deepEqual([book.status, book.currentPage, book.finishedAt], ['reading', 0, null]);

  const logged = await request('POST', `/api/readings/${book.id}/log`, { pages: 30 });
  assert.equal(logged.status, 200);
  assert.deepEqual([logged.body.currentPage, logged.body.status], [30, 'reading']);

  const finished = (await request('POST', `/api/readings/${book.id}/log`, { pages: 500 })).body; // capped at the total
  assert.deepEqual([finished.currentPage, finished.status], [100, 'finished']);
  assert.ok(finished.finishedAt);
  let now = await stats();
  assert.equal(now.reading.pagesThisWeek, before.reading.pagesThisWeek + 100);
  assert.equal(now.reading.booksFinished, before.reading.booksFinished + 1);

  // lowering the page of a finished book puts it back to reading and takes the finish back
  const back = (await request('PATCH', `/api/readings/${book.id}`, { currentPage: 90 })).body;
  assert.deepEqual([back.currentPage, back.status, back.finishedAt], [90, 'reading', null]);
  now = await stats();
  assert.equal(now.reading.pagesThisWeek, before.reading.pagesThisWeek + 90); // the difference, -10, was logged
  assert.equal(now.reading.booksFinished, before.reading.booksFinished);

  // setting finished jumps to the last page; the page can't pass the total
  const jumped = (await request('PATCH', `/api/readings/${book.id}`, { status: 'finished' })).body;
  assert.deepEqual([jumped.currentPage, jumped.status], [100, 'finished']);
  assert.equal((await request('PATCH', `/api/readings/${book.id}`, { totalPages: 80 })).body.currentPage, 80);
  assert.equal((await request('PATCH', `/api/readings/${book.id}`, { currentPage: 9999 })).body.currentPage, 80);

  assert.equal((await request('DELETE', `/api/readings/${book.id}`)).status, 204);
  assert.equal((await stats()).reading.pagesThisWeek, before.reading.pagesThisWeek + 80); // logged pages still count
});

test('logging pages on a to-read book starts it, and a book without a total never finishes by pages', async () => {
  const queued = (await request('POST', '/api/readings', { title: 'Queued', status: 'to-read', totalPages: '300' })).body;
  assert.deepEqual([queued.status, queued.totalPages], ['to-read', 300]);
  assert.equal((await request('POST', `/api/readings/${queued.id}/log`, { pages: 10 })).body.status, 'reading');

  const open = (await request('POST', '/api/readings', { title: 'Open ended', totalPages: null })).body;
  assert.equal(open.totalPages, null);
  const after = (await request('POST', `/api/readings/${open.id}/log`, { pages: 700 })).body;
  assert.deepEqual([after.currentPage, after.status], [700, 'reading']);
  assert.equal((await request('PATCH', `/api/readings/${open.id}`, { status: 'finished' })).body.currentPage, 700);
  assert.equal((await request('PATCH', `/api/readings/${open.id}`, { totalPages: '' })).body.totalPages, null);
});

test('the reading list is reading, then to-read, then finished, newest change first', async () => {
  const make = async (title, status) => (await request('POST', '/api/readings', { title, status, totalPages: 10 })).body;
  const a = await make('Order A', 'to-read');
  const b = await make('Order B', 'reading');
  const c = await make('Order C', 'reading');
  await request('PATCH', `/api/readings/${a.id}`, { status: 'finished' });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await request('PATCH', `/api/readings/${b.id}`, { title: 'Order B2' });
  const ours = (await request('GET', '/api/readings')).body.filter((book) => [a.id, b.id, c.id].includes(book.id));
  assert.deepEqual(ours.map((book) => book.id), [b.id, c.id, a.id]);
  const all = (await request('GET', '/api/readings')).body.map((book) => book.status);
  assert.deepEqual(all, [...all].sort((x, y) => ['reading', 'to-read', 'finished'].indexOf(x) - ['reading', 'to-read', 'finished'].indexOf(y)));
});

test('book input is checked', async () => {
  const book = (await request('POST', '/api/readings', { title: 'Checked' })).body;
  const total = 'Total pages must be a whole number from 1 to 20000.';
  await rejects('POST', '/api/readings', {}, 400, 'Title is required.');
  await rejects('POST', '/api/readings', { title: 'x', author: 'x'.repeat(121) }, 400, 'Author must be 120 characters or fewer.');
  await rejects('POST', '/api/readings', { title: 'x', totalPages: 0 }, 400, total);
  await rejects('POST', '/api/readings', { title: 'x', totalPages: 'many' }, 400, total);
  await rejects('POST', '/api/readings', { title: 'x', status: 'finished' }, 400, 'Status must be one of: to-read, reading.');
  await rejects('PATCH', `/api/readings/${book.id}`, { title: '' }, 400, "Title can't be empty.");
  await rejects('PATCH', `/api/readings/${book.id}`, { currentPage: -1 }, 400, 'Current page must be a whole number from 0 to 20000.');
  await rejects('PATCH', `/api/readings/${book.id}`, { status: 'abandoned' }, 400, 'Status must be one of: to-read, reading, finished.');
  await rejects('POST', `/api/readings/${book.id}/log`, {}, 400, 'Pages is required.');
  await rejects('POST', `/api/readings/${book.id}/log`, { pages: 5001 }, 400, 'Pages must be a whole number from 1 to 5000.');
  await rejects('POST', '/api/readings/99999/log', { pages: 5 }, 404, 'Book not found.');
  await rejects('DELETE', '/api/readings/99999', undefined, 404, 'Book not found.');
});

test('quotes are listed in order and their length is checked', async () => {
  const created = await request('POST', '/api/quotes', { text: '  Wonder.  ', author: 'Someone' });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body, { id: created.body.id, text: 'Wonder.', author: 'Someone' });
  assert.equal((await request('POST', '/api/quotes', { text: 'x'.repeat(400) })).body.author, '');

  const edited = await request('PATCH', `/api/quotes/${created.body.id}`, { author: 'Anon' });
  assert.deepEqual([edited.body.text, edited.body.author], ['Wonder.', 'Anon']);
  const ids = (await request('GET', '/api/quotes')).body.map((q) => q.id);
  assert.deepEqual(ids, [...ids].sort((x, y) => x - y));

  await rejects('POST', '/api/quotes', {}, 400, 'Quote is required.');
  await rejects('POST', '/api/quotes', { text: 'x'.repeat(401) }, 400, 'Quote must be 400 characters or fewer.');
  await rejects('POST', '/api/quotes', { text: 'ok', author: 'x'.repeat(121) }, 400, 'Author must be 120 characters or fewer.');
  await rejects('PATCH', `/api/quotes/${created.body.id}`, { text: '' }, 400, "Quote can't be empty.");
  await rejects('PATCH', '/api/quotes/99999', {}, 404, 'Quote not found.');
  assert.equal((await request('DELETE', `/api/quotes/${created.body.id}`)).status, 204);
  await rejects('DELETE', `/api/quotes/${created.body.id}`, undefined, 404, 'Quote not found.');
});

test('settings read and change the app name and the sample-data flag', async () => {
  assert.deepEqual((await request('GET', '/api/settings')).body, { appName: 'Inward', sampleData: false }); // nothing seeded here
  const renamed = await request('PATCH', '/api/settings', { appName: '  My journal  ', sampleData: true });
  assert.deepEqual(renamed.body, { appName: 'My journal', sampleData: true });
  assert.deepEqual((await request('PATCH', '/api/settings', { sampleData: false })).body, { appName: 'My journal', sampleData: false });
  await rejects('PATCH', '/api/settings', { appName: '  ' }, 400, "App name can't be empty.");
  await rejects('PATCH', '/api/settings', { appName: 'x'.repeat(41) }, 400, 'App name must be 40 characters or fewer.');
  await rejects('PATCH', '/api/settings', { sampleData: 'no' }, 400, 'sampleData must be true or false.');
  assert.equal((await request('GET', '/api/settings')).body.appName, 'My journal'); // failed calls changed nothing
});

test('the day’s inward thoughts list what you started or worked on', async () => {
  const old = await newThought({ name: 'Started long ago', layers: [{ title: 'a' }] });
  const calm = await newThought({ name: 'Untouched today', layers: [{ title: 'b' }] });
  const long = '2026-01-10T23:30:00.000Z';
  server.backdate([old.id, calm.id], long);
  const fresh = await newThought({ name: 'Started today', layers: [{ title: 'c' }] });
  await new Promise((resolve) => setTimeout(resolve, 5)); // the mock answers within the same millisecond
  await request('POST', `/api/thoughts/${old.id}/layers`, { title: 'worked on today' });

  const today = (await request('GET', `/api/thoughts-of-day?day=${todayUtc()}&tz=UTC`)).body;
  const byId = (id) => today.find((t) => t.id === id);
  assert.equal(byId(fresh.id).startedThatDay, true);
  assert.equal(byId(old.id).startedThatDay, false);
  assert.equal(byId(old.id).layerCount, 2); // the same summary as the list
  assert.ok(byId(old.id).lastActivityAt.startsWith(todayUtc()));
  assert.equal(byId(calm.id), undefined);
  assert.ok(today.findIndex((t) => t.id === old.id) < today.findIndex((t) => t.id === fresh.id)); // latest activity first

  // the day is the viewer's local day: 23:30 UTC on the 10th is already the 11th in Auckland
  const utcDay = (await request('GET', '/api/thoughts-of-day?day=2026-01-10&tz=UTC')).body;
  assert.deepEqual(utcDay.map((t) => t.id).sort(), [calm.id, old.id].sort());
  assert.equal(utcDay[0].startedThatDay, true);
  const auckland = (await request('GET', '/api/thoughts-of-day?day=2026-01-11&tz=Pacific/Auckland')).body;
  assert.deepEqual(auckland.map((t) => t.id).sort(), [calm.id, old.id].sort());
  assert.deepEqual((await request('GET', '/api/thoughts-of-day?day=2026-01-12&tz=UTC')).body, []);

  await rejects('GET', '/api/thoughts-of-day', undefined, 400, 'day must be a date like 2026-11-17.');
  await rejects('GET', '/api/thoughts-of-day?day=today', undefined, 400, 'day must be a date like 2026-11-17.');
});

// The demo offers no export.
test('export is a dated download of every table', { skip: isDemo }, async () => {
  const response = await fetch(`${server.baseUrl}/api/export`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="inward-\d{4}-\d{2}-\d{2}\.json"$/);
  const body = await response.json();
  assert.deepEqual(Object.keys(body.tables), ['settings', 'thoughts', 'layers', 'tasks', 'day_notes', 'week_notes', 'subjects', 'readings', 'quotes', 'events']);
  assert.equal(body.tables.thoughts.length, (await request('GET', '/api/thoughts')).body.length);
  assert.ok(body.tables.events.length > 0);
});

test('erase needs a confirmation, deletes every entry and keeps the name and the quotes', async () => {
  const own = await startBackend({ seed: true });
  try {
    const ask = own.request;
    assert.ok((await ask('GET', '/api/thoughts')).body.length > 0);
    await ask('PATCH', '/api/settings', { appName: 'Kept name' });
    const quotes = (await ask('GET', '/api/quotes')).body;

    for (const body of [undefined, {}, { confirm: 'erase' }, { confirm: true }]) {
      const result = await ask('POST', '/api/erase', body);
      assert.equal(result.status, 400);
      assert.equal(result.body.error.message, 'Send { "confirm": "ERASE" } to delete all entries.');
    }
    assert.ok((await ask('GET', '/api/thoughts')).body.length > 0); // nothing was erased yet

    const erased = await ask('POST', '/api/erase', { confirm: 'ERASE' });
    assert.deepEqual([erased.status, erased.body], [200, { erased: true }]);
    for (const path of ['thoughts', 'tasks', 'subjects', 'readings']) assert.deepEqual((await ask('GET', `/api/${path}`)).body, []);
    assert.equal((await ask('GET', '/api/notes/' + todayUtc())).body.thinking, '');
    const numbers = (await ask('GET', '/api/stats?tz=UTC')).body;
    assert.deepEqual([numbers.thoughts.total, numbers.layers.total, numbers.streak], [0, 0, { current: 0, best: 0 }]);
    assert.equal(numbers.layers.deepest, null);
    assert.equal(numbers.layers.averageDepth, 0);
    assert.deepEqual((await ask('GET', '/api/quotes')).body, quotes);
    assert.deepEqual((await ask('GET', '/api/settings')).body, { appName: 'Kept name', sampleData: false });
    if (own.db) assert.equal(seedIfNew(own.db), false); // an erased database is not new
  } finally {
    await own.close();
  }
});

test('the seeded sample data gives a streak of 5 and a best of 6', async () => {
  const own = await startBackend({ seed: true });
  try {
    if (own.db) assert.equal(seedIfNew(own.db), false); // only once
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; // the sample data is placed in local time
    const numbers = (await own.request('GET', `/api/stats?tz=${encodeURIComponent(tz)}&days=14`)).body;
    assert.deepEqual(numbers.streak, { current: 5, best: 6 });
    assert.equal(numbers.activity.length, 14);
    assert.deepEqual(numbers.thoughts, { total: 6, newThisWeek: 3, coresReached: 1 });
    assert.deepEqual([numbers.layers.total, numbers.insights.total, numbers.layers.deepest.depth], [20, 3, 7]);
    assert.deepEqual(numbers.tasks, { doneToday: 2, open: 2 });
    assert.equal(numbers.study.subjects, 2);
    assert.deepEqual([numbers.reading.booksFinished, numbers.reading.inProgress], [1, 2]);

    assert.deepEqual((await own.request('GET', '/api/settings')).body, { appName: 'Inward', sampleData: true });
    assert.equal((await own.request('GET', '/api/quotes')).body.length, 5);
    assert.equal((await own.request('GET', '/api/quotes')).body[0].text, 'Know thyself.');
    const thoughts = (await own.request('GET', '/api/thoughts')).body;
    assert.deepEqual(thoughts.map((t) => t.symbol).sort(), ['avarice', 'envy', 'gluttony', 'pride', 'sloth', 'wrath']); // lust has nothing
    const snapping = thoughts.find((t) => t.name === 'Snapping at small things');
    assert.deepEqual([snapping.layerCount, snapping.exploredCount], [3, 2]);
    assert.equal(thoughts.find((t) => t.name.startsWith('Why I keep')).coreReached, true);
    assert.deepEqual((await own.request('GET', `/api/notes/${numbers.today}`)).body.willing.startsWith('Thirty minutes'), true);
  } finally {
    await own.close();
  }
});

test('a new database without sample data still gets the name, the flag and the quotes', { skip: isDemo }, () => {
  const db = openDatabase(':memory:');
  try {
    assert.equal(seedIfNew(db, { withSampleData: false }), true);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM thoughts').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM quotes').get().n, 5);
    assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'sample_data'").get().value, '0');
  } finally {
    db.close();
  }
});

// Raw request, so the Host and Origin headers can be set to anything.
const rawRequest = (method, path, headers) =>
  new Promise((resolve, reject) => {
    const req = http.request(new URL(path, server.baseUrl), { method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject).end();
  });

test('the API refuses a Host that is not a loopback name, whatever the Origin', { skip: isDemo }, async () => {
  const refused = await rawRequest('GET', '/api/export', { Host: 'evil.example:3000' });
  assert.equal(refused.status, 403);
  assert.deepEqual(refused.body, { error: { message: 'This request isn’t allowed.' } });
  for (const host of ['localhost:3000', '127.0.0.1:3000', '[::1]:3000']) {
    assert.equal((await rawRequest('GET', '/api/health', { Host: host })).status, 200, host);
  }
});

test('a write that carries another site’s Origin is refused; the same origin and no Origin are fine', { skip: isDemo }, async () => {
  const host = new URL(server.baseUrl).host;
  const before = (await request('GET', '/api/tasks')).body.length;
  for (const origin of ['http://evil.example', 'null']) {
    const refused = await rawRequest('POST', '/api/tasks/clear-done', { Host: host, Origin: origin });
    assert.equal(refused.status, 403, origin);
    assert.deepEqual(refused.body, { error: { message: 'This request isn’t allowed.' } });
  }
  assert.equal((await request('GET', '/api/tasks')).body.length, before);
  assert.equal((await rawRequest('POST', '/api/tasks/clear-done', { Host: host, Origin: `http://${host}` })).status, 200);
  assert.equal((await rawRequest('GET', '/api/health', { Host: host, Origin: 'http://evil.example' })).status, 200); // reads carry no state change
});
