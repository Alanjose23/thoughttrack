// Exports: createApp(db) -> Express app (JSON API under /api, static public/ and /shared).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { HttpError } from './validate.js';
import { thoughtsRouter } from './routes/thoughts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const sendError = (res, status, message) => res.status(status).json({ error: { message } });

export function createApp(db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, mode: 'server' }));
  app.use('/api', thoughtsRouter(db));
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
