import { json, readJson, currentUser } from '../auth/_utils.js';

const COURSES = { 'intro-trading': 'Вводное обучение', 'crypto-basics': 'КРИПТОБАЗА', 'crypto-everyday': 'Плати криптой', 'walt-wallet': 'WALT — КРИПТОПОРТФЕЛЬ И ВОЗМОЖНОСТИ КОШЕЛЬКА', 'crypto-market': 'КАК РАБОТАЕТ КРИПТОРЫНОК', 'crypto-wallets': 'КОШЕЛЬКИ И БЕЗОПАСНОСТЬ' , 'forex-basics': 'ФОРЕКС С НУЛЯ', 'forex-mt5': 'ФОРЕКС В MT5', 'gold-basics': 'ЗОЛОТО: ОСНОВЫ ТОРГОВЛИ', 'gold-tuda-suda': 'ТУДА-СЮДА' , 'algo-basics': 'АЛГОТРЕЙДИНГ С НУЛЯ', 'algo-mt5': 'СОВЕТНИКИ В MT5', 'algo-strategies': 'СТРАТЕГИИ И НАСТРОЙКИ РОБОТОВ', 'algo-testing': 'ТЕСТИРОВАНИЕ РОБОТОВ В MT5', 'algo-multibot': 'MULTIBOT — ФЛАГМАН KRIPTOVIK'};

async function ensureCourseAccessTable(env) {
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
}

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Войдите в аккаунт, чтобы увидеть свои курсы.' }, 401);
    await ensureCourseAccessTable(env);
    for (const [courseId, title] of Object.entries(COURSES)) await env.DB.prepare('UPDATE kv_course_access SET course_title = ? WHERE course_id = ?').bind(title, courseId).run();
    const result = await env.DB.prepare(
      'SELECT course_id, course_title, access_type, created_at FROM kv_course_access WHERE user_id = ? ORDER BY created_at DESC'
    ).bind(user.id).all();
    return json({
      ok: true,
      courses: (result.results || []).map(row => ({
        courseId: row.course_id,
        title: row.course_title,
        accessType: row.access_type,
        grantedAt: row.created_at
      }))
    });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось загрузить курсы.') }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Войдите в аккаунт, чтобы получить доступ к курсу.' }, 401);
    const body = await readJson(request);
    const courseId = String(body.courseId || '');
    const courseTitle = COURSES[courseId];
    if (!courseTitle) return json({ ok: false, error: 'Неизвестный курс.' }, 400);
    await ensureCourseAccessTable(env);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      'INSERT OR IGNORE INTO kv_course_access (user_id, course_id, course_title, access_type, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(user.id, courseId, courseTitle, 'self-study', now).run();
    const access = await env.DB.prepare(
      'SELECT course_id, course_title, access_type, created_at FROM kv_course_access WHERE user_id = ? AND course_id = ? LIMIT 1'
    ).bind(user.id, courseId).first();
    return json({
      ok: true,
      access: {
        courseId: access.course_id,
        title: access.course_title,
        accessType: access.access_type,
        grantedAt: access.created_at
      }
    }, 201);
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось открыть доступ к курсу.') }, 500);
  }
}
