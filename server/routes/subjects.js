// Things being studied (spec 8.3). Mounted at /api by app.js.
// Routes: /subjects (GET, POST), /subjects/:id (PATCH, DELETE), /subjects/:id/log (POST).
import { Router } from 'express';
import { nowIso, transaction } from '../db.js';
import { logEvent } from '../events.js';
import * as v from '../validate.js';

const toSubject = (row) => ({
  id: row.id,
  name: row.name,
  minutesTotal: row.minutes_total,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export function subjectsRouter(db) {
  const router = Router();
  const subjectRow = (id) => db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);

  router.get('/subjects', (req, res) => {
    const rows = db.prepare("SELECT * FROM subjects ORDER BY status = 'studying' DESC, updated_at DESC, id DESC").all();
    res.json(rows.map(toSubject));
  });

  router.post('/subjects', (req, res) => {
    const name = v.text(req.body, 'name', { label: 'Subject', required: true, max: 120 });
    const at = nowIso();
    const result = db.prepare('INSERT INTO subjects (name, created_at, updated_at) VALUES (?, ?, ?)').run(name, at, at);
    res.status(201).json(toSubject(subjectRow(Number(result.lastInsertRowid))));
  });

  router.patch('/subjects/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(subjectRow(id), 'Subject');
    const name = v.text(req.body, 'name', { label: 'Subject', allowEmpty: false, max: 120 });
    const status = v.oneOf(req.body, 'status', ['studying', 'done'], { label: 'Status' });

    transaction(db, () => {
      if (name !== undefined) db.prepare('UPDATE subjects SET name = ? WHERE id = ?').run(name, id);
      if (status !== undefined) db.prepare('UPDATE subjects SET status = ? WHERE id = ?').run(status, id);
      db.prepare('UPDATE subjects SET updated_at = ? WHERE id = ?').run(nowIso(), id);
    });
    res.json(toSubject(subjectRow(id)));
  });

  router.post('/subjects/:id/log', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(subjectRow(id), 'Subject');
    const minutes = v.integer(req.body, 'minutes', { label: 'Minutes', required: true, min: 1, max: 1440 });

    transaction(db, () => {
      const at = nowIso();
      db.prepare("UPDATE subjects SET minutes_total = minutes_total + ?, status = 'studying', updated_at = ? WHERE id = ?").run(minutes, at, id);
      logEvent(db, 'study_logged', id, minutes, at);
    });
    res.json(toSubject(subjectRow(id)));
  });

  // The events stay, so time already logged still counts.
  router.delete('/subjects/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(subjectRow(id), 'Subject');
    db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
