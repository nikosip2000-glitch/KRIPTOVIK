-- Telegram OIDC identity fields. Existing accounts remain unchanged until linked.
ALTER TABLE kv_users ADD COLUMN telegram_id TEXT;
ALTER TABLE kv_users ADD COLUMN telegram_username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_users_telegram_id ON kv_users(telegram_id) WHERE telegram_id IS NOT NULL;
