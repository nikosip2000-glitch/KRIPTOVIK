import { json, currentUser } from '../../auth/_utils.js';

const OWNER_LOGIN = 'nikosip2000';

export async function requireOwner(request, env) {
  if (!env.DB) return { response: json({ ok: false, error: 'База данных не подключена.' }, 503) };

  const user = await currentUser(request, env);
  if (!user) return { response: json({ ok: false, error: 'Необходима авторизация.' }, 401) };

  const login = String(user.login || '').trim().toLowerCase();
  if (user.role !== 'admin' || login !== OWNER_LOGIN) {
    return { response: json({ ok: false, error: 'Эта функция доступна только владельцу KRIPTOVIK.' }, 403) };
  }

  return { user };
}

export function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  return Boolean(origin) && origin === new URL(request.url).origin;
}

export async function ensureOwnerMemoryTables(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_koresh_owner_memory (
    id TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_koresh_owner_memory_updated ON kv_koresh_owner_memory(updated_at DESC)').run();

  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_koresh_owner_audit (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_koresh_owner_audit_created ON kv_koresh_owner_audit(created_at DESC)').run();
}

export async function auditOwnerAction(env, userId, action, details = {}) {
  await env.DB.prepare(`INSERT INTO kv_koresh_owner_audit(id, owner_user_id, action, details, created_at)
    VALUES(?,?,?,?,?)`)
    .bind(crypto.randomUUID(), userId, action, JSON.stringify(details).slice(0, 2000), Math.floor(Date.now() / 1000))
    .run();
}
