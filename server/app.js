// Exports: createApp(db) -> Express app (JSON API under /api, static public/ and /shared).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { HttpError } from './validate.js';
import { dataRouter } from './routes/data.js';
import { notesRouter } from './routes/notes.js';
import { quotesRouter } from './routes/quotes.js';
import { readingsRouter } from './routes/readings.js';
import { settingsRouter } from './routes/settings.js';
import { statsRouter } from './routes/stats.js';
import { subjectsRouter } from './routes/subjects.js';
import { tasksRouter } from './routes/tasks.js';
import { thoughtsRouter } from './routes/thoughts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sendError = (res, status, message) => res.status(status).json({ error: { message } });

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']); // what HOST may be
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']); // as a Host header's hostname
const hostnameOf = (host) => {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
};

// Keeps other websites out of the API. A bound-to-loopback server only answers for loopback names (a DNS rebinding
// page reaches it under its own name), and a write from a page must come from the server's own origin.
function guardApi(req, res, next) {
  if (LOOPBACK_HOSTS.has(config.host) && !LOOPBACK_NAMES.has(hostnameOf(req.headers.host))) return sendError(res, 403, 'This request isn’t allowed.');
  const origin = req.headers.origin;
  if (origin !== undefined && !['GET', 'HEAD'].includes(req.method)) {
    let from = null;
    try {
      from = new URL(origin).host;
    } catch {} // an Origin of "null" is not ours
    if (from !== req.headers.host) return sendError(res, 403, 'This request isn’t allowed.');
  }
  next();
}

export function createApp(db) {
  const app = express();
  app.use('/api', guardApi);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, mode: 'server' }));
  for (const router of [thoughtsRouter, tasksRouter, notesRouter, subjectsRouter, readingsRouter, quotesRouter, settingsRouter, statsRouter, dataRouter]) {
    app.use('/api', router(db));
  }
  app.use('/api', (req, res) => sendError(res, 404, 'No such API route.'));

  app.use(express.static(path.join(root, 'public')));
  app.use('/shared', express.static(path.join(root, 'shared')));

  app.use((error, req, res, next) => {
    if (error instanceof HttpError) return sendError(res, error.status, error.message);
    if (error.type === 'entity.parse.failed') return sendError(res, 400, 'The request body must be valid JSON.');
    if (error.type === 'entity.too.large') return sendError(res, 413, 'The request body is too large (1 MB at most).');
    console.error(error);
    sendError(res, 500, 'Something went wrong on the server. Check the terminal for details.');
  });

  return app;
}
