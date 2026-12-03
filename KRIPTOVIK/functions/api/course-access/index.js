import { json, currentUser } from '../auth/_utils.js';

const COURSE_ID = 'intro-trading';
const COURSE_TITLE = 'Основы трейдинга с MetaTrader 5';

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Войдите в аккаунт, чтобы увидеть свои курсы.' }, 401);

    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS kv_course_access (
        user_id TEXT NOT NULL,
        course_id TEXT NOT NULL,
        course_title TEXT NOT NULL,
        access_type TEXT NOT NULL DEFAULT 'self-study',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, course_id),
        FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
      )
    `).run();

    const result = await env.DB.prepare(
      'SELECT course_id, course_title, access_type, created_at FROM kv_course_access WHERE user_id = ? ORDER BY created_at DESC'
    ).bind(user.id).all();

    return json({
      ok: true,
      courses: (result.results || []).map(row => ({
        courseId: row.course_id,
        title: row.course_title || COURSE_TITLE,
        accessType: row.access_type,
        grantedAt: row.created_at
      }))
    });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось загрузить курсы.') }, 500);
  }
}
