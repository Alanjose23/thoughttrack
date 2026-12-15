// Exports
//   startTestServer({ seed = false }) -> { request(method, path, body), baseUrl, db, backdate(thoughtIds, iso), close() }
//       the real server on a fresh in-memory database (seeded with the sample data when asked).
//   startMockBackend({ seed = false }) -> { request, backdate, close() }
//       the demo's in-browser API (demo/mock-api.js) over an in-memory storage object; no baseUrl or db.
//   isDemo, startBackend(options)  the backend api.test.js runs on: API_BACKEND=demo picks the mock.
// request resolves to { status, body } (body is null for 204). API tests talk to the app only through it.
// backdate moves a thought and its layers to the given time, for tests that need history.
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';
import { seedIfNew } from '../server/seed.js';
import { createMockApi, emptyData } from '../demo/mock-api.js';

export async function startTestServer({ seed = false } = {}) {
  const db = openDatabase(':memory:');
  if (seed) seedIfNew(db);
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function request(method, path, body) {
    const response = await fetch(baseUrl + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  async function close() {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  function backdate(thoughtIds, iso) {
    for (const id of thoughtIds) {
      db.prepare('UPDATE thoughts SET created_at = ?, updated_at = ? WHERE id = ?').run(iso, iso, id);
      db.prepare('UPDATE layers SET created_at = ?, updated_at = ? WHERE thought_id = ?').run(iso, iso, id);
    }
  }

  return { request, baseUrl, db, backdate, close };
}

export async function startMockBackend({ seed = false } = {}) {
  // Like localStorage: what is stored is text, so every load is a fresh copy.
  let stored = seed ? null : JSON.stringify(emptyData());
  const storage = { load: () => (stored === null ? null : JSON.parse(stored)), save: (data) => (stored = JSON.stringify(data)) };
  const handle = createMockApi(storage);

  async function request(method, path, body) {
    const url = new URL(path, 'http://demo.invalid');
    // Round trip through JSON as the fetch shim does, so undefined fields and the like behave as on the wire.
    const sent = body === undefined ? undefined : JSON.parse(JSON.stringify(body));
    const { status, body: answer } = handle(method, url.pathname, Object.fromEntries(url.searchParams), sent);
    return { status, body: answer === null ? null : JSON.parse(JSON.stringify(answer)) };
  }

  function backdate(thoughtIds, iso) {
    const data = JSON.parse(stored);
    for (const t of data.thoughts) if (thoughtIds.includes(t.id)) Object.assign(t, { createdAt: iso, updatedAt: iso });
    for (const l of data.layers) if (thoughtIds.includes(l.thoughtId)) Object.assign(l, { createdAt: iso, updatedAt: iso });
    stored = JSON.stringify(data);
  }

  return { request, backdate, close: async () => {} };
}

export const isDemo = process.env.API_BACKEND === 'demo';
export const startBackend = isDemo ? startMockBackend : startTestServer;
