-- KR-to-USDT exchange foundation. Exchange remains disabled until explicitly activated.
CREATE TABLE IF NOT EXISTS kv_kr_exchange_settings (
  id TEXT PRIMARY KEY CHECK (id = 'default'),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  rate_kr_per_usdt TEXT NOT NULL DEFAULT '10',
  min_kr INTEGER NOT NULL DEFAULT 50 CHECK (min_kr >= 1),
  max_kr INTEGER NOT NULL DEFAULT 30000 CHECK (max_kr >= min_kr),
  allowed_networks TEXT NOT NULL DEFAULT '["TRC20","ERC20","TON"]',
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO kv_kr_exchange_settings
  (id, enabled, rate_kr_per_usdt, min_kr, max_kr, allowed_networks, updated_at)
VALUES
  ('default', 0, '10', 50, 30000, '["TRC20","ERC20","TON"]', unixepoch());

CREATE TABLE IF NOT EXISTS kv_kr_exchange_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kr_amount INTEGER NOT NULL CHECK (kr_amount > 0),
  usdt_amount_cents INTEGER NOT NULL CHECK (usdt_amount_cents > 0),
  rate_kr_per_usdt TEXT NOT NULL,
  network TEXT NOT NULL CHECK (network IN ('TRC20','ERC20','TON')),
  wallet_address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','paid','cancelled')),
  admin_note TEXT,
  payout_tx_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  processed_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_kv_kr_exchange_user
  ON kv_kr_exchange_requests(user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_kv_kr_exchange_status
  ON kv_kr_exchange_requests(status, created_at);
