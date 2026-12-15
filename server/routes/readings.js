// Books (spec 8.3, "Reading progress rules"). Mounted at /api by app.js.
// Routes: /readings (GET, POST), /readings/:id (PATCH, DELETE), /readings/:id/log (POST).
import { Router } from 'express';
import { nowIso, transaction } from '../db.js';
import { logEvent, undoEvent } from '../events.js';
import * as v from '../validate.js';

const STATUSES = ['to-read', 'reading', 'finished'];

const toReading = (row) => ({
  id: row.id,
  title: row.title,
  author: row.author,
  totalPages: row.total_pages,
  currentPage: row.current_page,
  status: row.status,
  finishedAt: row.finished_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export function readingsRouter(db) {
  const router = Router();
  const readingRow = (id) => db.prepare('SELECT * FROM readings WHERE id = ?').get(id);

  // Applies a page and/or status change to a book and logs the events it implies. Call inside a transaction.
  function applyProgress(id, { currentPage, status }) {
    const book = readingRow(id);
    const total = book.total_pages;
    const pageGiven = currentPage !== undefined;
    let page = currentPage ?? book.current_page;
    let next = status ?? book.status;

    if (total != null) page = Math.min(page, total);
    if (status === 'finished' && total != null) page = total;
    if (pageGiven && total != null && page === total && page > 0) next = 'finished';
    if (pageGiven && next === 'to-read' && page > book.current_page) next = 'reading';
    if (pageGiven && !status && book.status === 'finished' && total != null && page < total) next = 'reading';

    const at = nowIso();
    if (page !== book.current_page) logEvent(db, 'pages_read', id, page - book.current_page, at);
    if (next === 'finished' && book.status !== 'finished') logEvent(db, 'book_finished', id, 1, at);
    if (next !== 'finished' && book.status === 'finished') undoEvent(db, 'book_finished', id);
    db.prepare('UPDATE readings SET current_page = ?, status = ?, finished_at = ?, updated_at = ? WHERE id = ?')
      .run(page, next, next === 'finished' ? (book.finished_at ?? at) : null, at, id);
  }

  router.get('/readings', (req, res) => {
    const rows = db
      .prepare("SELECT * FROM readings ORDER BY CASE status WHEN 'reading' THEN 0 WHEN 'to-read' THEN 1 ELSE 2 END, updated_at DESC, id DESC")
      .all();
    res.json(rows.map(toReading));
  });

  router.post('/readings', (req, res) => {
    const title = v.text(req.body, 'title', { label: 'Title', required: true, max: 200 });
    const author = v.text(req.body, 'author', { label: 'Author', max: 120 }) ?? '';
    const totalPages = v.integer(req.body, 'totalPages', { label: 'Total pages', nullable: true, min: 1, max: 20000 }) ?? null;
    const status = v.oneOf(req.body, 'status', ['to-read', 'reading'], { label: 'Status' }) ?? 'reading';
    const at = nowIso();
    const result = db
      .prepare('INSERT INTO readings (title, author, total_pages, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(title, author, totalPages, status, at, at);
    res.status(201).json(toReading(readingRow(Number(result.lastInsertRowid))));
  });

  router.patch('/readings/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(readingRow(id), 'Book');
    const title = v.text(req.body, 'title', { label: 'Title', allowEmpty: false, max: 200 });
    const author = v.text(req.body, 'author', { label: 'Author', max: 120 });
    const totalPages = v.integer(req.body, 'totalPages', { label: 'Total pages', nullable: true, min: 1, max: 20000 });
    const currentPage = v.integer(req.body, 'currentPage', { label: 'Current page', min: 0, max: 20000 });
    const status = v.oneOf(req.body, 'status', STATUSES, { label: 'Status' });

    transaction(db, () => {
      if (title !== undefined) db.prepare('UPDATE readings SET title = ? WHERE id = ?').run(title, id);
      if (author !== undefined) db.prepare('UPDATE readings SET author = ? WHERE id = ?').run(author, id);
      if (totalPages !== undefined) db.prepare('UPDATE readings SET total_pages = ? WHERE id = ?').run(totalPages, id);
      applyProgress(id, { currentPage, status });
    });
    res.json(toReading(readingRow(id)));
  });

  router.post('/readings/:id/log', (req, res) => {
    const id = v.idParam(req.params.id);
    const book = v.found(readingRow(id), 'Book');
    const pages = v.integer(req.body, 'pages', { label: 'Pages', required: true, min: 1, max: 5000 });
    transaction(db, () => applyProgress(id, { currentPage: book.current_page + pages }));
    res.json(toReading(readingRow(id)));
  });

  // The events stay, so pages already logged still count.
  router.delete('/readings/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(readingRow(id), 'Book');
    db.prepare('DELETE FROM readings WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
