PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS kv_users (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 150000,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kv_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_kv_sessions_user_id ON kv_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_kv_sessions_expires_at ON kv_sessions(expires_at);
