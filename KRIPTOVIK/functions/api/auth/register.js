import { json, readJson, normalizeLogin, validLogin, passwordHash, randomToken, sha256, sessionCookie, SESSION_SECONDS } from './_utils.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена. В Cloudflare привяжите базу к переменной DB.' }, 503);
    const body = await readJson(request);
    const login = normalizeLogin(body.login);
    const password = String(body.password || '');
    const name = String(body.name || '').trim().slice(0, 40);
    const referralCode = String(body.ref || '').trim().toLowerCase().slice(0, 40);
    if (!validLogin(login)) return json({ ok: false, error: 'Логин должен содержать 3–24 символа: латинские буквы, цифры, точку, дефис или подчёркивание.' }, 400);
    if (password.length < 8 || password.length > 128) return json({ ok: false, error: 'Пароль должен содержать от 8 до 128 символов.' }, 400);

    const existing = await env.DB.prepare('SELECT id FROM kv_users WHERE login = ? LIMIT 1').bind(login).first();
    if (existing) return json({ ok: false, error: 'Этот логин уже занят. Выбери другой.' }, 409);

    let managerId = null;
    if (referralCode) {
      const manager = await env.DB.prepare("SELECT id FROM kv_users WHERE lower(referral_code) = ? AND account_type = 'manager' AND role = 'user' LIMIT 1").bind(referralCode).first();
      if (manager) managerId = manager.id;
    }

    const id = crypto.randomUUID();
    const { hash, salt } = await passwordHash(password);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      'INSERT INTO kv_users (id, login, display_name, password_hash, password_salt, password_iterations, role, created_at, manager_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(id, login, name || login, hash, salt, 100000, 'user', now, managerId).run();

    const token = randomToken();
    await env.DB.prepare('INSERT INTO kv_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256(token), id, now + SESSION_SECONDS, now).run();
    return json({ ok: true, user: { id, login, name: name || login, role: 'user' } }, 201, { 'Set-Cookie': sessionCookie(token) });
  } catch (error) {
    const message = String(error?.message || 'Внутренняя ошибка сервера.');
    if (/no such table|no such column/i.test(message)) return json({ ok: false, error: 'Таблицы авторизации или поля CRM ещё не созданы. Проверьте миграции D1.' }, 503);
    if (/unique constraint/i.test(message)) return json({ ok: false, error: 'Этот логин уже занят. Выбери другой.' }, 409);
    return json({ ok: false, error: message }, 500);
  }
}
