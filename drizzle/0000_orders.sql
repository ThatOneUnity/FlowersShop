CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  submission_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  details TEXT NOT NULL
);
