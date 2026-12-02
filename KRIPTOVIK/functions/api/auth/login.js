import { json, readJson, normalizeLogin, validLogin, passwordHash, randomToken, sha256, sessionCookie, SESSION_SECONDS } from './_utils.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена. Проверь привязку DB.' }, 503);
    const body = await readJson(request);
    const login = normalizeLogin(body.login);
    const password = String(body.password || '');
    if (!validLogin(login) || password.length < 1 || password.length > 128) return json({ ok: false, error: 'Неверный логин или пароль.' }, 401);
    const user = await env.DB.prepare('SELECT id, login, display_name, password_hash, password_salt, role FROM kv_users WHERE login = ? LIMIT 1').bind(login).first();
    if (!user) return json({ ok: false, error: 'Неверный логин или пароль.' }, 401);
    const check = await passwordHash(password, user.password_salt);
    if (check.hash !== user.password_hash) return json({ ok: false, error: 'Неверный логин или пароль.' }, 401);

    const token = randomToken();
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('INSERT INTO kv_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256(token), user.id, now + SESSION_SECONDS, now).run();
    return json({ ok: true, user: { id: user.id, login: user.login, name: user.display_name || user.login, role: user.role || 'user' } }, 200, { 'Set-Cookie': sessionCookie(token) });
  } catch (error) {
    const message = String(error?.message || 'Внутренняя ошибка сервера.');
    if (/no such table|no such column/i.test(message)) return json({ ok: false, error: 'Таблицы авторизации ещё не созданы. Выполните migrations/0001_auth.sql в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}
