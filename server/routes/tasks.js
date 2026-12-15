// The checklist (spec 8.3). Mounted at /api by app.js.
// Routes: /tasks (GET, POST), /tasks/clear-done (POST), /tasks/:id (PATCH, DELETE).
import { Router } from 'express';
import { nowIso, transaction } from '../db.js';
import { logEvent, undoEvent } from '../events.js';
import * as v from '../validate.js';

const toTask = (row) => ({
  id: row.id,
  text: row.text,
  done: row.done === 1,
  position: row.position,
  doneAt: row.done_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export function tasksRouter(db) {
  const router = Router();
  const taskRow = (id) => db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);

  router.get('/tasks', (req, res) => {
    res.json(db.prepare('SELECT * FROM tasks ORDER BY position, id').all().map(toTask));
  });

  router.post('/tasks', (req, res) => {
    const text = v.text(req.body, 'text', { label: 'Task', required: true, max: 200 });
    const at = nowIso();
    const { position } = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM tasks').get();
    const result = db
      .prepare('INSERT INTO tasks (text, position, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(text, position, at, at);
    res.status(201).json(toTask(taskRow(Number(result.lastInsertRowid))));
  });

  // Clearing keeps the events, so "done today" and the streak don't shrink.
  router.post('/tasks/clear-done', (req, res) => {
    const { changes } = db.prepare('DELETE FROM tasks WHERE done = 1').run();
    res.json({ deleted: changes });
  });

  router.patch('/tasks/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    const task = v.found(taskRow(id), 'Task');
    const text = v.text(req.body, 'text', { label: 'Task', allowEmpty: false, max: 200 });
    const done = v.boolean(req.body, 'done', { label: 'done' });

    transaction(db, () => {
      const at = nowIso();
      if (text !== undefined) db.prepare('UPDATE tasks SET text = ? WHERE id = ?').run(text, id);
      if (done !== undefined && done !== (task.done === 1)) {
        db.prepare('UPDATE tasks SET done = ?, done_at = ? WHERE id = ?').run(done ? 1 : 0, done ? at : null, id);
        if (done) logEvent(db, 'task_done', id, 1, at);
        else undoEvent(db, 'task_done', id);
      }
      db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(at, id);
    });
    res.json(toTask(taskRow(id)));
  });

  router.delete('/tasks/:id', (req, res) => {
    const id = v.idParam(req.params.id);
    v.found(taskRow(id), 'Task');
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    res.status(204).end();
  });

  return router;
}
