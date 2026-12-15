// Exports: startTestServer() -> { request(method, path, body), baseUrl, db, close() }.
// request resolves to { status, body } (body is null for 204). API tests talk to the app only through it.
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

export async function startTestServer() {
  const db = openDatabase(':memory:');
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

  return { request, baseUrl, db, close };
}
