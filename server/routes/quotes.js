// The quotes shown in the ring (spec 8.3). Mounted at /api by app.js.
// Routes: /quotes (GET, POST), /quotes/:id (PATCH, DELETE).
import { Router } from 'express';
import { nowIso } from '../db.js';
import * as v from '../validate.js';

const toQuote = (row) => ({ id: row.id, text: row.text, author: row.author });

export function quotesRouter(db) {
  const router = Router();
  const quoteRow = (id) => db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);

  router.get('/quotes', (req, res) => {
    res.json(db.prepare('SELECT * FROM quotes ORDER BY id').all().map(toQuote));
  });

  router.post('/quotes', (req, res) => {
    const text = v.text(req.body, 'text', { label: 'Quote', required: true, max: 400 });
    const author = v.text(req.body, 'author', { label: 'Author', max: 120 }) ?? '';
    const result = db.prepare('INSERT INTO quotes (text, author, created_at) VALUES (?, ?, ?)').run(text, author, nowIso());
    res.status(201).json(toQuote(quoteRow(Number(result.lastInsertRowid))));
  });

  router.patch('/quotes/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(quoteRow(id), 'Quote');
    const text = v.text(req.body, 'text', { label: 'Quote', allowEmpty: false, max: 400 });
    const author = v.text(req.body, 'author', { label: 'Author', max: 120 });
    if (text !== undefined) db.prepare('UPDATE quotes SET text = ? WHERE id = ?').run(text, id);
    if (author !== undefined) db.prepare('UPDATE quotes SET author = ? WHERE id = ?').run(author, id);
    res.json(toQuote(quoteRow(id)));
  });

  router.delete('/quotes/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(quoteRow(id), 'Quote');
    db.prepare('DELETE FROM quotes WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
