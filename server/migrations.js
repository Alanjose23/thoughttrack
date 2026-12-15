// Append-only: never edit a migration that has shipped, add a new one. Position + 1 is the user_version.
const SYMBOLS = `('avarice','envy','wrath','sloth','gluttony','lust','pride')`;

export const migrations = [
  // 1: the whole schema (design decision D1)
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE thoughts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    core_reached INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    symbol TEXT CHECK (symbol IN ${SYMBOLS})
  );

  CREATE TABLE layers (
    id INTEGER PRIMARY KEY,
    thought_id INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
    depth INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    is_insight INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    symbol TEXT CHECK (symbol IN ${SYMBOLS}),
    UNIQUE (thought_id, depth)
  );

  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL,
    done_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE day_notes (
    day TEXT PRIMARY KEY,
    thinking TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE week_notes (
    week TEXT PRIMARY KEY,
    willing TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE subjects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    minutes_total INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'studying' CHECK (status IN ('studying','done')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE readings (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    total_pages INTEGER,
    current_page INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'reading' CHECK (status IN ('to-read','reading','finished')),
    finished_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE quotes (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    ref_id INTEGER,
    amount INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  CREATE INDEX events_created_at ON events (created_at);
  CREATE INDEX events_kind_ref ON events (kind, ref_id);
  `,
];
