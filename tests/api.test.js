import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

let server;
let request;
before(async () => {
  server = await startTestServer();
  request = server.request;
});
after(() => server.close());

const newThought = async (body) => (await request('POST', '/api/thoughts', body)).body;
const depths = (thought) => thought.layers.map((layer) => [layer.depth, layer.title]);

test('health reports server mode and unknown API routes are a JSON 404', async () => {
  assert.deepEqual((await request('GET', '/api/health')).body, { ok: true, mode: 'server' });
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
