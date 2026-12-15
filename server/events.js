// The history behind the numbers (spec 8.2).
// Exports: logEvent(db, kind, refId, amount = 1, at = now), undoEvent(db, kind, refId).
import { nowIso } from './db.js';

export function logEvent(db, kind, refId, amount = 1, at = nowIso()) {
  db.prepare('INSERT INTO events (kind, ref_id, amount, created_at) VALUES (?, ?, ?, ?)').run(kind, refId, amount, at);
}

// Reversing an action deletes the most recent matching event.
export function undoEvent(db, kind, refId) {
  db.prepare(
    'DELETE FROM events WHERE id = (SELECT id FROM events WHERE kind = ? AND ref_id = ? ORDER BY id DESC LIMIT 1)',
  ).run(kind, refId);
}
