import { json } from './_utils.js';
export async function onRequestGet({ env }) {
  if (!env.DB) return json({ ok: false, api: 'online', database: 'not_connected', error: 'D1 binding DB не подключён.' }, 503);
  try {
    await env.DB.prepare('SELECT id FROM kv_users LIMIT 1').all();
    await env.DB.prepare('SELECT token_hash FROM kv_sessions LIMIT 1').all();
    return json({ ok: true, api: 'online', database: 'connected', schema: 'ready' });
  } catch (error) {
    return json({ ok: false, api: 'online', database: 'connected', schema: 'not_ready', error: 'Выполните migrations/0001_auth.sql в базе D1.' }, 503);
  }
}
