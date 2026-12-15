// Your data (spec 8.3, D5). Mounted at /api by app.js.
// Routes: /export (GET: every table as a JSON download), /erase (POST: deletes all entries).
import { Router } from 'express';
import { nowIso, transaction } from '../db.js';
import * as v from '../validate.js';

const TABLES = ['settings', 'thoughts', 'layers', 'tasks', 'day_notes', 'week_notes', 'subjects', 'readings', 'quotes', 'events'];
// Erasing keeps the app name and the quotes. Layers go with their thoughts (ON DELETE CASCADE).
const ERASED = ['thoughts', 'tasks', 'day_notes', 'week_notes', 'subjects', 'readings', 'events'];

export function dataRouter(db) {
  const router = Router();

  router.get('/export', (req, res) => {
    const tables = Object.fromEntries(TABLES.map((table) => [table, db.prepare(`SELECT * FROM ${table}`).all()]));
    const exportedAt = nowIso();
    res.set('Content-Disposition', `attachment; filename="inward-${exportedAt.slice(0, 10)}.json"`);
    res.json({ exportedAt, tables });
  });

  router.post('/erase', (req, res) => {
    if (req.body?.confirm !== 'ERASE') throw new v.HttpError(400, 'Send { "confirm": "ERASE" } to delete all entries.');
    transaction(db, () => {
      for (const table of ERASED) db.exec(`DELETE FROM ${table}`);
      db.exec("DELETE FROM settings WHERE key = 'sample_data'");
    });
    res.json({ erased: true });
  });

  return router;
}
