import { json, currentUser, readJson } from '../auth/_utils.js';

const STATUSES = ['Новичок', 'Ученик', 'Мастер', 'Трейдер', 'Аналитик', 'Менеджер'];
const ACHIEVEMENTS = new Set(['first-step','intro-graduate','market-observer','risk-guardian','strategy-builder','terminal-explorer','indicator-reader','active-member']);

async function requireOwner(request, env) {
  if (!env.DB) return { error: json({ ok: false, error: 'База данных не подключена.' }, 503) };
  const user = await currentUser(request, env);
  if (!user) return { error: json({ ok: false, error: 'Необходима авторизация.' }, 401) };
  if (user.role !== 'admin' || String(user.login).toLowerCase() !== 'nikosip2000') return { error: json({ ok: false, error: 'Недостаточно прав.' }, 403) };
  return { user };
}

export async function onRequestGet({ request, env }) {
  try {
    const auth = await requireOwner(request, env);
    if (auth.error) return auth.error;
    const result = await env.DB.prepare(
      `SELECT id, login, display_name, full_name, phone, role, created_at,
              account_type, status, achievements_json
         FROM kv_users ORDER BY created_at DESC`
    ).all();
    const users = (result.results || []).map(row => ({
      id: row.id, login: row.login, name: row.full_name || row.display_name || row.login,
      phone: row.phone || '', accountType: row.account_type || 'client',
      status: row.status || 'Новичок', achievements: parseAchievements(row.achievements_json),
      createdAt: new Date(Number(row.created_at) * 1000).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' })
    }));
    return json({ ok: true, users });
  } catch (error) {
    const message = String(error?.message || 'Не удалось загрузить пользователей.');
    if (/no such column/i.test(message)) return json({ ok: false, error: 'Примените миграции профиля 0002, 0003 и новую миграцию 0007 в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const auth = await requireOwner(request, env);
    if (auth.error) return auth.error;
    const body = await readJson(request);
    const id = String(body.id || '').trim();
    if (!id) return json({ ok: false, error: 'Не указан пользователь.' }, 400);
    const target = await env.DB.prepare('SELECT id, login FROM kv_users WHERE id = ? LIMIT 1').bind(id).first();
    if (!target) return json({ ok: false, error: 'Пользователь не найден.' }, 404);
    if (String(target.login).toLowerCase() === 'nikosip2000') return json({ ok: false, error: 'Настройки владельца защищены.' }, 403);

    const accountType = body.accountType === 'manager' ? 'manager' : body.accountType === 'client' ? 'client' : '';
    if (!accountType) return json({ ok: false, error: 'Выберите тип аккаунта.' }, 400);
    const status = String(body.status || '');
    if (!STATUSES.includes(status)) return json({ ok: false, error: 'Недопустимый статус.' }, 400);
    if (accountType === 'manager' && status !== 'Менеджер') return json({ ok: false, error: 'Для менеджера должен быть установлен статус «Менеджер».' }, 400);
    if (accountType === 'client' && status === 'Менеджер') return json({ ok: false, error: 'Статус «Менеджер» доступен только типу аккаунта «Менеджер».' }, 400);
    const achievements = Array.isArray(body.achievements) ? [...new Set(body.achievements.filter(x => ACHIEVEMENTS.has(x)))] : [];
    await env.DB.prepare(
      'UPDATE kv_users SET account_type = ?, status = ?, achievements_json = ? WHERE id = ?'
    ).bind(accountType, status, JSON.stringify(achievements), id).run();
    return json({ ok: true, user: { id, accountType, status, achievements } });
  } catch (error) {
    const message = String(error?.message || 'Не удалось сохранить пользователя.');
    if (/no such column/i.test(message)) return json({ ok: false, error: 'Сначала примените миграцию 0007 в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}

function parseAchievements(value) {
  try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed.filter(x => ACHIEVEMENTS.has(x)) : []; }
  catch { return []; }
}
