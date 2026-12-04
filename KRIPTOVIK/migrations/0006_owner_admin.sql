-- KRIPTOVIK owner administrator: only this account keeps admin access.
UPDATE kv_users
SET role = CASE WHEN lower(login) = 'nikosip2000' THEN 'admin' ELSE 'user' END;
