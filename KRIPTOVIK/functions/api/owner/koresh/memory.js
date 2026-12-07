import { json, readJson } from '../../auth/_utils.js';
import { requireOwner, sameOrigin, ensureOwnerMemoryTables, auditOwnerAction } from './_auth.js';

export async function onRequestGet({ request, env }) {
  try {
    const auth = await requireOwner(request, env);
    if (auth.response) return auth.response;

    await ensureOwnerMemoryTables(env);
    const rows = await env.DB.prepare(`SELECT id, content, category, created_at, updated_at
      FROM kv_koresh_owner_memory ORDER BY updated_at DESC LIMIT 100`).all();

    return json({
      ok: true,
      memories: (rows.results || []).map(row => ({
        id: row.id,
        content: row.content,
        category: row.category,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }))
    });
  } catch {
    return json({ ok: false, error: 'Не удалось загрузить личную память Кореша.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ ok: false, error: 'Запрос отклонён.' }, 403);
    const auth = await requireOwner(request, env);
    if (auth.response) return auth.response;

    const contentLength = Number(request.headers.get('Content-Length') || 0);\n    if (contentLength > 6000) return json({ ok: false, error: 'Запрос слишком большой.' }, 413);\n    const body = await readJson(request);
    const content = String(body?.content || '').trim();
    const category = String(body?.category || 'general').trim().toLowerCase();

    if (!content) return json({ ok: false, error: 'Текст воспоминания пустой.' }, 400);
    if (content.length > 4000) return json({ ok: false, error: 'Одно воспоминание не должно превышать 4000 символов.' }, 413);
    if (!/^[a-z0-9_-]{1,32}$/.test(category)) return json({ ok: false, error: 'Некорректная категория.' }, 400);

    await ensureOwnerMemoryTables(env);
    const now = Math.floor(Date.now() / 1000);
    const id = crypto.randomUUID();
    await env.DB.prepare(`INSERT INTO kv_koresh_owner_memory(id, content, category, created_at, updated_at)
      VALUES(?,?,?,?,?)`).bind(id, content, category, now, now).run();

    await auditOwnerAction(env, auth.user.id, 'memory.create', { id, category });
    return json({ ok: true, memory: { id, content, category, createdAt: now, updatedAt: now } }, 201);
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось сохранить воспоминание.') }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ ok: false, error: 'Запрос отклонён.' }, 403);
    const auth = await requireOwner(request, env);
    if (auth.response) return auth.response;

    const id = new URL(request.url).searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, error: 'Некорректный ID воспоминания.' }, 400);

    await ensureOwnerMemoryTables(env);
    const result = await env.DB.prepare('DELETE FROM kv_koresh_owner_memory WHERE id=?').bind(id).run();
    if (!result.meta?.changes) return json({ ok: false, error: 'Воспоминание не найдено.' }, 404);

    await auditOwnerAction(env, auth.user.id, 'memory.delete', { id });
    return json({ ok: true });
  } catch {
    return json({ ok: false, error: 'Не удалось удалить воспоминание.' }, 500);
  }
}
