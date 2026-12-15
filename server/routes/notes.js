// The itinerary notes (spec 8.3): Thinking is kept per day, Willing per the Monday of that day's week.
// Routes: /notes/:day (GET, PUT).
import { Router } from 'express';
import { nowIso, transaction } from '../db.js';
import { weekStart } from '../../shared/activity.js';
import * as v from '../validate.js';

export function notesRouter(db) {
  const router = Router();

  function readNotes(day) {
    const week = weekStart(day);
    const thinking = db.prepare('SELECT thinking, updated_at FROM day_notes WHERE day = ?').get(day);
    const willing = db.prepare('SELECT willing, updated_at FROM week_notes WHERE week = ?').get(week);
    return {
      day,
      thinking: thinking?.thinking ?? '',
      updatedAt: thinking?.updated_at ?? null,
      week,
      willing: willing?.willing ?? '',
      willingUpdatedAt: willing?.updated_at ?? null,
    };
  }

  router.get('/notes/:day', (req, res) => {
    res.json(readNotes(v.date(req.params.day, 'day')));
  });

  router.put('/notes/:day', (req, res) => {
    const day = v.date(req.params.day, 'day');
    const thinking = v.text(req.body, 'thinking', { label: 'Thinking note', max: 20000, trim: false });
    const willing = v.text(req.body, 'willing', { label: 'Willing note', max: 20000, trim: false });

    transaction(db, () => {
      const at = nowIso();
      if (thinking !== undefined) {
        db.prepare('INSERT INTO day_notes (day, thinking, updated_at) VALUES (?, ?, ?) ON CONFLICT (day) DO UPDATE SET thinking = excluded.thinking, updated_at = excluded.updated_at')
          .run(day, thinking, at);
      }
      if (willing !== undefined) {
        db.prepare('INSERT INTO week_notes (week, willing, updated_at) VALUES (?, ?, ?) ON CONFLICT (week) DO UPDATE SET willing = excluded.willing, updated_at = excluded.updated_at')
          .run(weekStart(day), willing, at);
      }
    });
    res.json(readNotes(day));
  });

  return router;
}
