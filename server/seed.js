// First-run content (spec 8.4, appendix C).
// Exports: seedIfNew(db, { withSampleData = true, now = new Date() }) -> true if it seeded.
// A database is new until it has an app name; erasing keeps the name, so an erased database is not re-seeded.
import { transaction } from './db.js';
import { logEvent } from './events.js';
import { sampleData } from '../shared/sample-data.js';

const QUOTES = [
  ['Know thyself.', 'Inscription at Delphi'],
  ['The unexamined life is not worth living.', 'Socrates, in Plato’s Apology'],
  ['Look within. Within is the fountain of good, and it will ever bubble up, if thou wilt ever dig.', 'Marcus Aurelius, tr. George Long'],
  ['A journey of a thousand miles begins with a single step.', 'Lao Tzu'],
  ['I went to the woods because I wished to live deliberately.', 'Henry David Thoreau, Walden'],
];

function insertSampleData(db, data) {
  const ids = { thought: [], layer: [], task: [], subject: [], reading: [] };
  const insert = (type, sql, ...params) => ids[type].push(Number(db.prepare(sql).run(...params).lastInsertRowid));

  for (const t of data.thoughts) {
    insert('thought', 'INSERT INTO thoughts (name, symbol, core_reached, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      t.name, t.symbol, t.coreReached ? 1 : 0, t.createdAt, t.updatedAt);
  }
  for (const l of data.layers) {
    insert('layer', 'INSERT INTO layers (thought_id, depth, title, details, symbol, is_insight, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ids.thought[l.thoughtIndex], l.depth, l.title, l.details, l.symbol, l.isInsight ? 1 : 0, l.createdAt, l.updatedAt);
  }
  data.tasks.forEach((t, position) => {
    insert('task', 'INSERT INTO tasks (text, done, position, done_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      t.text, t.done ? 1 : 0, position + 1, t.doneAt, t.createdAt, t.doneAt ?? t.createdAt);
  });
  for (const n of data.notes) db.prepare('INSERT INTO day_notes (day, thinking, updated_at) VALUES (?, ?, ?)').run(n.day, n.thinking, n.updatedAt);
  for (const n of data.weekNotes) db.prepare('INSERT INTO week_notes (week, willing, updated_at) VALUES (?, ?, ?)').run(n.week, n.willing, n.updatedAt);
  for (const s of data.subjects) {
    insert('subject', 'INSERT INTO subjects (name, minutes_total, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      s.name, s.minutesTotal, s.status, s.createdAt, s.updatedAt);
  }
  for (const r of data.readings) {
    insert('reading', 'INSERT INTO readings (title, author, total_pages, current_page, status, finished_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      r.title, r.author, r.totalPages, r.currentPage, r.status, r.finishedAt, r.createdAt, r.updatedAt);
  }
  for (const e of [...data.events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    logEvent(db, e.kind, ids[e.type][e.index], e.amount, e.createdAt);
  }
}

export function seedIfNew(db, { withSampleData = true, now = new Date() } = {}) {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'app_name'").get()) return false;
  transaction(db, () => {
    const data = sampleData(now);
    const setting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    setting.run('app_name', data.appName);
    setting.run('sample_data', withSampleData ? '1' : '0');
    for (const [text, author] of QUOTES) {
      db.prepare('INSERT INTO quotes (text, author, created_at) VALUES (?, ?, ?)').run(text, author, now.toISOString());
    }
    if (withSampleData) insertSampleData(db, data);
  });
  return true;
}
