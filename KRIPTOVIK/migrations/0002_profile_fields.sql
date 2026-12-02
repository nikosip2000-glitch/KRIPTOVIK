ALTER TABLE kv_users ADD COLUMN full_name TEXT NOT NULL DEFAULT '';
ALTER TABLE kv_users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
UPDATE kv_users SET full_name = display_name WHERE full_name = '';
