ALTER TABLE orders ADD COLUMN workflow TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_created ON orders (created_at DESC, id DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS florist_accounts (
  login TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  credential_version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS florist_sessions (
  token_hash TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  credential_version INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS florist_sessions_expiration ON florist_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS florist_login_limits (
  bucket_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
