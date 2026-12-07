CREATE TABLE IF NOT EXISTS kv_payment_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  item_title TEXT NOT NULL,
  amount TEXT NOT NULL,
  fiat TEXT NOT NULL,
  status TEXT NOT NULL,
  invoice_id TEXT UNIQUE,
  pay_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  paid_at INTEGER,
  FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kv_payment_orders_user ON kv_payment_orders(user_id,created_at);
