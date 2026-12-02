import { json, getCookie, sha256, clearSessionCookie } from './_utils.js';
export async function onRequestPost({ request, env }) {
  try {
    const token = getCookie(request, 'kv_session');
    if (token && env.DB) await env.DB.prepare('DELETE FROM kv_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось завершить сеанс.') }, 500, { 'Set-Cookie': clearSessionCookie() });
  }
}
