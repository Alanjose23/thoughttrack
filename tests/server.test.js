import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.js';
import { migrations } from '../server/migrations.js';
import { startTestServer } from './helpers.js';

test('a new database migrates to user_version 1 and reopening it is a no-op', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inward-'));
  const file = path.join(dir, 'app.db');
  try {
    const db = openDatabase(file);
    assert.equal(migrations.length, 1);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
    assert.deepEqual(tables, ['day_notes', 'events', 'layers', 'quotes', 'readings', 'settings', 'subjects', 'tasks', 'thoughts', 'week_notes']);
    db.prepare("INSERT INTO settings (key, value) VALUES ('kept', 'yes')").run();
    db.close();

    const again = openDatabase(file);
    assert.equal(again.prepare('PRAGMA user_version').get().user_version, 1);
    assert.equal(again.prepare("SELECT value FROM settings WHERE key = 'kept'").get().value, 'yes');
    again.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the schema enforces unique depths, known symbols and cascading deletes', () => {
  const db = openDatabase(':memory:');
  const at = '2027-01-01T00:00:00.000Z';
  db.prepare('INSERT INTO thoughts (id, name, created_at, updated_at) VALUES (1, ?, ?, ?)').run('t', at, at);
  const addLayer = (depth, symbol = null) =>
    db.prepare('INSERT INTO layers (thought_id, depth, symbol, created_at, updated_at) VALUES (1, ?, ?, ?, ?)').run(depth, symbol, at, at);
  addLayer(1);
  assert.throws(() => addLayer(1), /UNIQUE/);
  assert.throws(() => addLayer(2, 'joy'), /CHECK/);
  db.prepare('DELETE FROM thoughts WHERE id = 1').run();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM layers').get().n, 0);
  db.close();
});

test('a body that is not JSON is a readable 400', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.baseUrl}/api/thoughts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name": ',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: { message: 'The request body must be valid JSON.' } });
  } finally {
    await server.close();
  }
});

test('thought and layer writes log and undo their events', async () => {
  const { request, db, close } = await startTestServer();
  const kinds = () => db.prepare('SELECT kind, ref_id FROM events ORDER BY id').all().map((e) => `${e.kind}:${e.ref_id}`);
  try {
    const { body: thought } = await request('POST', '/api/thoughts', { name: 'Logged', layers: [{ title: 'a' }, { title: 'b' }] });
    const [first, second] = thought.layers;
    assert.deepEqual(kinds(), [`thought_created:${thought.id}`, `layer_added:${first.id}`, `layer_added:${second.id}`]);

    await request('PATCH', `/api/layers/${second.id}`, { isInsight: true });
    await request('PATCH', `/api/thoughts/${thought.id}`, { coreReached: true });
    assert.equal(kinds().length, 5);
    await request('PATCH', `/api/layers/${second.id}`, { isInsight: false });
    await request('PATCH', `/api/thoughts/${thought.id}`, { coreReached: false });
    assert.equal(kinds().length, 3);

    await request('PATCH', `/api/layers/${first.id}`, { isInsight: true });
    await request('DELETE', `/api/layers/${first.id}`); // takes its layer_added and insight_marked with it
    assert.deepEqual(kinds(), [`thought_created:${thought.id}`, `layer_added:${second.id}`]);

    const { body: added } = await request('POST', `/api/thoughts/${thought.id}/layers`, {});
    assert.equal(kinds().at(-1), `layer_added:${added.id}`);
  } finally {
    await close();
  }
});
