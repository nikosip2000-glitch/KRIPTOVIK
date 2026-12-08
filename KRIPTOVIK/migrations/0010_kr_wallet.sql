CREATE TABLE IF NOT EXISTS kv_kr_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  operation TEXT NOT NULL,
  description TEXT NOT NULL,
  reference_id TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kv_kr_transactions_user
  ON kv_kr_transactions(user_id, created_at);
