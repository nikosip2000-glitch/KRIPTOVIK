import { json, currentUser } from '../auth/_utils.js';

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База данных не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Необходима авторизация.' }, 401);
    if (user.role !== 'admin') return json({ ok: false, error: 'Недостаточно прав.' }, 403);

    const result = await env.DB.prepare(
      `SELECT id, login, display_name, full_name, phone, role, created_at
         FROM kv_users ORDER BY created_at DESC`
    ).all();
    const users = (result.results || []).map(row => ({
      id: row.id,
      login: row.login,
      name: row.full_name || row.display_name || row.login,
      phone: row.phone || '',
      role: row.role || 'user',
      createdAt: new Date(Number(row.created_at) * 1000).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' })
    }));
    return json({ ok: true, users });
  } catch (error) {
    const message = String(error?.message || 'Не удалось загрузить пользователей.');
    if (/no such column/i.test(message)) return json({ ok: false, error: 'Выполните миграции профиля 0002 и 0003 в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}
