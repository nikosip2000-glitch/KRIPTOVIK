import { json } from '../../auth/_utils.js';

export const REPO = 'nikosip2000-glitch/KRIPTOVIK';
export const BASE_BRANCH = 'main';
const API = 'https://api.github.com';

export function isEditablePath(value) {
  return /\.(html?|css|scss|less|js|mjs|jsx|ts|tsx|json|sql|md|txt|xml|svg|ya?ml|toml|webmanifest|csv|py|sh|conf|ini|properties)$/i.test(String(value || ''));
}

export function validProjectPath(value) {
  const path = String(value || '').replace(/^\/+/, '');
  if (!path.startsWith('KRIPTOVIK/')) return null;
  if (path.includes('..') || path.includes('\\') || path.includes('//')) return null;
  if (/(^|\/)(\.env(?:\.|$)|secrets?\.|.*\.pem$|.*\.key$)/i.test(path)) return null;
  if (path.length > 240) return null;
  return path;
}

export async function githubRequest(env, path, options = {}) {
  const token = String(env.GITHUB_TOKEN || '').trim();
  if (!token) return { error: json({ ok: false, code: 'GITHUB_TOKEN_MISSING', error: 'Не подключён GitHub-токен. Добавь GITHUB_TOKEN в Cloudflare Pages → Settings → Variables and Secrets.' }, 503) };

  const response = await fetch(API + path, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });

  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!response.ok) {
    const status = response.status === 401 || response.status === 403 ? 502 : response.status;
    return { status: response.status, error: json({ ok: false, error: 'GitHub API: ' + String(data.message || response.statusText || 'ошибка запроса').slice(0, 240) }, status) };
  }
  return { data };
}

export function decodeGithubFile(encoded) {
  const binary = atob(String(encoded || '').replace(/\n/g, ''));
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeGithubFile(content) {
  const bytes = new TextEncoder().encode(String(content));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function isJsonRequest(request) {
  return (request.headers.get('content-type') || '').toLowerCase().includes('application/json');
}
