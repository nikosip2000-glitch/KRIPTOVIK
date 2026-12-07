import { json } from '../../auth/_utils.js';
import { requireOwner, sameOrigin } from './_auth.js';
import { REPO, BASE_BRANCH, validProjectPath, isEditablePath, githubRequest, decodeGithubFile } from './_github.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireOwner(request, env);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const path = url.searchParams.get('path');
  if (path) {
    const safePath = validProjectPath(path);
    if (!safePath || !isEditablePath(safePath)) return json({ ok: false, error: 'Путь вне папки проекта или запрещён.' }, 400);
    const result = await githubRequest(env, '/repos/' + REPO + '/contents/' + safePath.split('/').map(encodeURIComponent).join('/') + '?ref=' + BASE_BRANCH);
    if (result.error) return result.error;
    if (Array.isArray(result.data) || result.data.type !== 'file') return json({ ok: false, error: 'Это не файл.' }, 400);
    const size = Number(result.data.size || 0);
    if (size > 300000) return json({ ok: false, error: 'Файл больше 300 КБ — пока не открываю его в редакторе.' }, 413);
    return json({
      ok: true,
      file: {
        path: safePath,
        name: result.data.name,
        sha: result.data.sha,
        size,
        content: decodeGithubFile(result.data.content)
      }
    });
  }

  const tree = await githubRequest(env, '/repos/' + REPO + '/git/trees/' + BASE_BRANCH + '?recursive=1');
  if (tree.error) return tree.error;
  if (tree.data.truncated) return json({ ok: false, error: 'Список проекта слишком большой для одного запроса.' }, 502);
  const files = (tree.data.tree || [])
    .filter(item => item.type === 'blob' && item.path.startsWith('KRIPTOVIK/'))
    .filter(item => validProjectPath(item.path) && isEditablePath(item.path))
    .map(item => ({ path: item.path, size: item.size || 0 }))
    .sort((a,b) => a.path.localeCompare(b.path));
  return json({ ok: true, repository: REPO, branch: BASE_BRANCH, files });
}
