const ITERATIONS = 100000;
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const COOKIE_NAME = 'kv_session';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });
}

export async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) throw new Error('Ожидается JSON-запрос.');
  try { return await request.json(); } catch { throw new Error('Некорректный формат запроса.'); }
}

export function normalizeLogin(value) {
  return String(value || '').trim().toLowerCase();
}

export function validLogin(login) {
  return /^[a-z0-9._-]{3,24}$/.test(login);
}

export async function passwordHash(password, saltHex) {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return { hash: bytesToHex(new Uint8Array(bits)), salt: bytesToHex(salt) };
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export function randomToken() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

export function sessionCookie(token) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function currentUser(request, env) {
  const token = getCookie(request, COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const sql = `SELECT u.id, u.login, u.display_name, u.full_name, u.phone, u.avatar_data, u.role, u.status, u.account_type, u.achievements_json
       FROM kv_sessions s JOIN kv_users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`;
  try {
    return await env.DB.prepare(sql).bind(tokenHash, Math.floor(Date.now() / 1000)).first() || null;
  } catch (error) {
    if (!/no such column/i.test(String(error?.message || error))) throw error;
    try {
      return await env.DB.prepare(
        `SELECT u.id, u.login, u.display_name, u.full_name, u.phone, u.role, u.status, u.account_type, u.achievements_json
           FROM kv_sessions s JOIN kv_users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`
      ).bind(tokenHash, Math.floor(Date.now() / 1000)).first() || null;
    } catch (fallbackError) {
      if (!/no such column/i.test(String(fallbackError?.message || fallbackError))) throw fallbackError;
      return await env.DB.prepare(
        `SELECT u.id, u.login, u.display_name, u.role
           FROM kv_sessions s JOIN kv_users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`
      ).bind(tokenHash, Math.floor(Date.now() / 1000)).first() || null;
    }
  }
}

export function publicUser(row) {
  return { id: row.id, login: row.login, name: row.full_name || row.display_name || row.login, fullName: row.full_name || row.display_name || '', phone: row.phone || '', avatarData: row.avatar_data || '', role: row.role || 'user', rankStatus: row.status || 'Новичок', status: String(row.login || '').toLowerCase() === 'nikosip2000' ? 'Колян' : (row.status || 'Новичок'), accountType: row.account_type || 'client', achievements: (() => { try { const value = JSON.parse(row.achievements_json || '[]'); return Array.isArray(value) ? value : []; } catch { return []; } })() };
}

export function bytesToHex(bytes) { return [...bytes].map(b => b.toString(16).padStart(2, '0')).join(''); }
function hexToBytes(hex) { return new Uint8Array((hex.match(/.{1,2}/g) || []).map(x => parseInt(x, 16))); }
function bytesToBase64Url(bytes) {
  let binary = ''; for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
export { ITERATIONS, SESSION_SECONDS };
