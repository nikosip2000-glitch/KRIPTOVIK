import { json, readJson, currentUser, normalizeLogin, validLogin, passwordHash } from './_utils.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const sessionUser = await currentUser(request, env);
    if (!sessionUser) return json({ ok: false, error: 'Сессия истекла. Войдите снова.' }, 401);
    const body = await readJson(request);
    const current = await env.DB.prepare(
      'SELECT id, login, display_name, full_name, phone, avatar_data, password_hash, password_salt FROM kv_users WHERE id = ? LIMIT 1'
    ).bind(sessionUser.id).first();
    if (!current) return json({ ok: false, error: 'Пользователь не найден.' }, 404);

    const login = normalizeLogin(body.login ?? current.login);
    const avatarData = body.avatarData === undefined ? (current.avatar_data || '') : String(body.avatarData || '');
    if (avatarData && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(avatarData) || avatarData.length > 90000)) return json({ ok: false, error: 'Фото слишком большое или имеет неподдерживаемый формат.' }, 400);
    const fullName = String(body.fullName ?? current.full_name ?? current.display_name ?? '').trim().slice(0, 120);
    const phone = String(body.phone ?? current.phone ?? '').trim().slice(0, 30);
    const newPassword = String(body.newPassword || '');
    const currentPassword = String(body.currentPassword || '');

    if (!validLogin(login)) return json({ ok: false, error: 'Логин: 3–24 символа, латинские буквы, цифры, точка, дефис или подчёркивание.' }, 400);
    if (newPassword && (newPassword.length < 8 || newPassword.length > 128)) return json({ ok: false, error: 'Новый пароль должен содержать от 8 до 128 символов.' }, 400);
    if ((login !== current.login || newPassword) && !currentPassword) return json({ ok: false, error: 'Для смены логина или пароля укажите текущий пароль.' }, 400);

    if (login !== current.login || newPassword) {
      const check = await passwordHash(currentPassword, current.password_salt);
      if (check.hash !== current.password_hash) return json({ ok: false, error: 'Текущий пароль указан неверно.' }, 403);
    }
    if (login !== current.login) {
      const duplicate = await env.DB.prepare('SELECT id FROM kv_users WHERE login = ? AND id != ? LIMIT 1').bind(login, current.id).first();
      if (duplicate) return json({ ok: false, error: 'Этот логин уже занят.' }, 409);
    }

    let passwordHashValue = current.password_hash;
    let passwordSalt = current.password_salt;
    if (newPassword) {
      const hashed = await passwordHash(newPassword);
      passwordHashValue = hashed.hash;
      passwordSalt = hashed.salt;
    }

    await env.DB.prepare(
      'UPDATE kv_users SET login = ?, display_name = ?, full_name = ?, phone = ?, avatar_data = ?, password_hash = ?, password_salt = ? WHERE id = ?'
    ).bind(login, fullName || login, fullName, phone, avatarData, passwordHashValue, passwordSalt, current.id).run();

    return json({ ok: true, user: { id: current.id, login, name: fullName || login, fullName, phone, avatarData, avatar_data: avatarData, role: sessionUser.role || 'user' } });
  } catch (error) {
    const message = String(error?.message || 'Внутренняя ошибка сервера.');
    if (/no such column/i.test(message)) return json({ ok: false, error: /avatar_data/i.test(message) ? 'Сначала выполните миграцию 0003_avatar_data.sql в базе D1.' : 'Сначала выполните миграцию 0002_profile_fields.sql в базе D1.' }, 503);
    if (/unique constraint/i.test(message)) return json({ ok: false, error: 'Этот логин уже занят.' }, 409);
    return json({ ok: false, error: message }, 500);
  }
}
