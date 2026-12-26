import { json, randomToken, sha256, passwordHash, sessionCookie, SESSION_SECONDS } from '../_utils.js';

function hex(bytes) {
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
}

async function hmac(keyBytes, message) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

async function verifyInitData(initData, botToken) {
  if (typeof initData !== 'string' || !initData || initData.length > 8192) throw new Error('Telegram не передал данные Mini App.');
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash') || '';
  if (!/^[a-f0-9]{64}$/i.test(receivedHash)) throw new Error('Некорректная подпись Telegram.');
  params.delete('hash');
  const pairs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const checkString = pairs.map(([key, value]) => key + '=' + value).join('\n');
  const secretKey = await hmac(new TextEncoder().encode('WebAppData'), botToken);
  const calculatedHash = hex(await hmac(secretKey, checkString));
  const a = new TextEncoder().encode(calculatedHash.toLowerCase());
  const b = new TextEncoder().encode(receivedHash.toLowerCase());
  if (a.length !== b.length || !crypto.subtle.timingSafeEqual && a.some((v, i) => v !== b[i])) throw new Error('Подпись Telegram не прошла проверку.');
  if (crypto.subtle.timingSafeEqual && !crypto.subtle.timingSafeEqual(a, b)) throw new Error('Подпись Telegram не прошла проверку.');

  const authDate = Number(params.get('auth_date') || 0);
  const now = Math.floor(Date.now() / 1000);
  if (!authDate || authDate > now + 60 || now - authDate > 86400) throw new Error('Данные Telegram устарели. Перезапустите Mini App.');
  let user;
  try { user = JSON.parse(params.get('user') || ''); } catch { throw new Error('Telegram не передал профиль пользователя.'); }
  if (!user || !user.id) throw new Error('Не удалось определить Telegram-пользователя.');
  return user;
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: false, error: 'На сайте не настроен секрет Telegram.' }, 503);
    const body = await request.json().catch(() => ({}));
    const tg = await verifyInitData(body.initData, String(env.TELEGRAM_BOT_TOKEN));
    const telegramId = String(tg.id);
    const now = Math.floor(Date.now() / 1000);

    let user = await env.DB.prepare(
      'SELECT id, login, display_name, role FROM kv_users WHERE telegram_id = ? LIMIT 1'
    ).bind(telegramId).first();

    if (!user) {
      const login = ('tg' + telegramId).slice(0, 24);
      const byLogin = await env.DB.prepare(
        'SELECT id, login, display_name, role, telegram_id FROM kv_users WHERE login = ? LIMIT 1'
      ).bind(login).first();

      if (byLogin) {
        if (byLogin.telegram_id && byLogin.telegram_id !== telegramId) {
          return json({ ok: false, error: 'Этот аккаунт уже связан с другим Telegram.' }, 409);
        }
        if (!byLogin.telegram_id) {
          await env.DB.prepare(
            'UPDATE kv_users SET telegram_id = ?, telegram_username = ? WHERE id = ? AND telegram_id IS NULL'
          ).bind(telegramId, String(tg.username || '').slice(0, 64), byLogin.id).run();
        }
        user = byLogin;
      } else {
        const id = crypto.randomUUID();
        const password = randomToken();
        const hashed = await passwordHash(password);
        const firstName = String(tg.first_name || '').trim();
        const lastName = String(tg.last_name || '').trim();
        const name = (firstName + ' ' + lastName).trim().slice(0, 40) || String(tg.username || ('Telegram ' + telegramId)).slice(0, 40);
        await env.DB.prepare(
          'INSERT INTO kv_users (id, login, display_name, password_hash, password_salt, password_iterations, role, created_at, telegram_id, telegram_username) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(id, login, name, hashed.hash, hashed.salt, 100000, 'user', now, telegramId, String(tg.username || '').slice(0, 64)).run();
        user = { id, login, display_name: name, role: 'user' };
      }
    }

    const token = randomToken();
    await env.DB.prepare(
      'INSERT INTO kv_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).bind(await sha256(token), user.id, now + SESSION_SECONDS, now).run();

    return json({
      ok: true,
      user: { id: user.id, login: user.login, name: user.display_name || user.login, role: user.role || 'user' }
    }, 200, { 'Set-Cookie': sessionCookie(token) });
  } catch (error) {
    const message = String(error?.message || 'Ошибка входа через Telegram Mini App.');
    if (/no such table|no such column/i.test(message)) return json({ ok: false, error: 'Не найдены поля Telegram в базе D1. Проверьте миграцию 0011_telegram_login.sql.' }, 503);
    return json({ ok: false, error: message }, 401);
  }
}
