// Your numbers (spec 8.2, 8.3, D10). Mounted at /api by app.js.
// Routes: /stats (GET) with ?tz= and ?days= (1 to 90, default 14).
import { Router } from 'express';
import { dayFormatter, summarizeActivity } from '../../shared/activity.js';
import * as v from '../validate.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const count = (db, sql, ...params) => db.prepare(sql).get(...params).n;

export function statsRouter(db) {
  const router = Router();

  router.get('/stats', (req, res) => {
    const days = v.integer(req.query, 'days', { min: 1, max: 90 }) ?? 14;
    const tz = v.timeZone(req.query.tz);
    const now = new Date();
    const events = db.prepare('SELECT kind, amount, created_at AS createdAt FROM events').all();
    const { today, activity, streak, weekSum } = summarizeActivity(events, { tz, days, now });
    const dayOf = dayFormatter(tz);

    const thoughts = count(db, 'SELECT COUNT(*) AS n FROM thoughts');
    const layers = count(db, 'SELECT COUNT(*) AS n FROM layers');
    const deepest = db
      .prepare(`SELECT t.id AS thoughtId, t.name, COUNT(*) AS depth FROM thoughts t JOIN layers l ON l.thought_id = t.id
                GROUP BY t.id ORDER BY depth DESC, t.updated_at DESC, t.id DESC LIMIT 1`)
      .get();

    res.json({
      today,
      thoughts: {
        total: thoughts,
        newThisWeek: count(db, 'SELECT COUNT(*) AS n FROM thoughts WHERE created_at >= ?', new Date(now - WEEK_MS).toISOString()),
        coresReached: count(db, 'SELECT COUNT(*) AS n FROM thoughts WHERE core_reached = 1'),
      },
      layers: { total: layers, averageDepth: thoughts ? Math.round((layers / thoughts) * 10) / 10 : 0, deepest: deepest ?? null },
      insights: { total: count(db, 'SELECT COUNT(*) AS n FROM layers WHERE is_insight = 1') },
      tasks: {
        doneToday: events.filter((e) => e.kind === 'task_done' && dayOf(e.createdAt) === today).length,
        open: count(db, 'SELECT COUNT(*) AS n FROM tasks WHERE done = 0'),
      },
      study: { minutesThisWeek: weekSum('study_logged'), subjects: count(db, "SELECT COUNT(*) AS n FROM subjects WHERE status = 'studying'") },
      reading: {
        pagesThisWeek: weekSum('pages_read'),
        pagesTotal: count(db, 'SELECT COALESCE(SUM(current_page), 0) AS n FROM readings'),
        booksFinished: count(db, "SELECT COUNT(*) AS n FROM readings WHERE status = 'finished'"),
        inProgress: count(db, "SELECT COUNT(*) AS n FROM readings WHERE status = 'reading'"),
      },
      streak,
      activity,
    });
  });

  return router;
}
