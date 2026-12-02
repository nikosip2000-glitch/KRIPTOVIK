import { json, currentUser, publicUser } from './_utils.js';
export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const user = await currentUser(request, env);
    return json({ ok: true, user: user ? publicUser(user) : null });
  } catch (error) {
    const message = String(error?.message || 'Ошибка проверки сессии.');
    if (/no such table|no such column/i.test(message)) return json({ ok: false, error: 'Таблицы авторизации ещё не созданы. Выполните migrations/0001_auth.sql в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}
