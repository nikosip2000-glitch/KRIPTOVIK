import { json, currentUser, readJson } from '../auth/_utils.js';

const OWNER_LOGIN = 'nikosip2000';

async function authUser(request, env) {
  if (!env.DB) return { response: json({ ok: false, error: 'База данных не подключена.' }, 503) };
  const user = await currentUser(request, env);
  if (!user) return { response: json({ ok: false, error: 'Необходима авторизация.' }, 401) };
  if (user.role === 'admin' && String(user.login || '').trim().toLowerCase() === OWNER_LOGIN) {
    return { response: json({ ok: false, error: 'Для личной памяти владельца используй рабочее пространство KORESH.' }, 403) };
  }
  return { user };
}

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  return Boolean(origin) && origin === new URL(request.url).origin;
}

async function ensureTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_koresh_user_memory (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general', created_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_koresh_user_memory_user_time ON kv_koresh_user_memory(user_id, created_at DESC)').run();
}

export async function onRequestGet({ request, env }) {
  try {
    const auth = await authUser(request, env);
    if (auth.response) return auth.response;
    await ensureTable(env);
    const rows = await env.DB.prepare(`SELECT id,content,category,created_at FROM kv_koresh_user_memory
      WHERE user_id=? ORDER BY created_at DESC LIMIT 100`).bind(auth.user.id).all();
    return json({ ok: true, memories: rows.results || [] });
  } catch {
    return json({ ok: false, error: 'Не удалось загрузить память аккаунта.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ ok: false, error: 'Запрос отклонён.' }, 403);
    const auth = await authUser(request, env);
    if (auth.response) return auth.response;
    const body = await readJson(request);
    const content = String(body?.content || '').trim();
    const category = String(body?.category || 'general').trim().toLowerCase();
    if (!content || content.length > 4000) return json({ ok: false, error: 'Текст должен содержать от 1 до 4000 символов.' }, 400);
    if (!/^[a-z0-9_-]{1,32}$/.test(category)) return json({ ok: false, error: 'Некорректная категория.' }, 400);
    await ensureTable(env);
    const id = crypto.randomUUID();
    const createdAt = Math.floor(Date.now()/1000);
    await env.DB.prepare('INSERT INTO kv_koresh_user_memory(id,user_id,content,category,created_at) VALUES(?,?,?,?,?)')
      .bind(id, auth.user.id, content, category, createdAt).run();
    return json({ ok: true, memory: { id, content, category, created_at: createdAt } }, 201);
  } catch {
    return json({ ok: false, error: 'Не удалось сохранить память аккаунта.' }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ ok: false, error: 'Запрос отклонён.' }, 403);
    const auth = await authUser(request, env);
    if (auth.response) return auth.response;
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, error: 'Некорректный ID записи.' }, 400);
    await ensureTable(env);
    const result = await env.DB.prepare('DELETE FROM kv_koresh_user_memory WHERE id=? AND user_id=?')
      .bind(id, auth.user.id).run();
    if (!result.meta?.changes) return json({ ok: false, error: 'Запись не найдена.' }, 404);
    return json({ ok: true });
  } catch {
    return json({ ok: false, error: 'Не удалось удалить запись памяти.' }, 500);
  }
}
