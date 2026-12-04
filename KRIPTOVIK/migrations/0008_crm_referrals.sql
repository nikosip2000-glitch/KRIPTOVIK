-- CRM: manager ownership and referral attribution
ALTER TABLE kv_users ADD COLUMN manager_id TEXT REFERENCES kv_users(id) ON DELETE SET NULL;
ALTER TABLE kv_users ADD COLUMN referral_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_users_referral_code ON kv_users(referral_code) WHERE referral_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_kv_users_manager_id ON kv_users(manager_id);
UPDATE kv_users SET referral_code = lower(login) WHERE account_type = 'manager' AND (referral_code IS NULL OR referral_code = '');
