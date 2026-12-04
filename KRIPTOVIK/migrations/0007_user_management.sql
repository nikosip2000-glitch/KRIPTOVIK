-- KRIPTOVIK user management: client/manager classification, learning status and achievements.
ALTER TABLE kv_users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'client' CHECK (account_type IN ('client', 'manager'));
ALTER TABLE kv_users ADD COLUMN status TEXT NOT NULL DEFAULT 'Новичок' CHECK (status IN ('Новичок', 'Ученик', 'Мастер', 'Трейдер', 'Аналитик', 'Менеджер'));
ALTER TABLE kv_users ADD COLUMN achievements_json TEXT NOT NULL DEFAULT '[]';

-- Keep the owner's administrator permission separate from the visible account type/status.
UPDATE kv_users SET account_type = 'client', status = 'Новичок' WHERE lower(login) <> 'nikosip2000';
