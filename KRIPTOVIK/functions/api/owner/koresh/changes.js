import { json, readJson } from '../../auth/_utils.js';
import { requireOwner, sameOrigin, ensureOwnerMemoryTables, auditOwnerAction } from './_auth.js';
import { REPO, BASE_BRANCH, validProjectPath, isEditablePath, githubRequest, encodeGithubFile } from './_github.js';

async function ensureChangesTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_koresh_change_proposals (
    id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL, title TEXT NOT NULL,
    changes_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    branch_name TEXT, pull_request_url TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_koresh_change_proposals_owner ON kv_koresh_change_proposals(owner_user_id, created_at DESC)').run();
}

export async function onRequestGet({ request, env }) {
  try {
    const auth = await requireOwner(request, env);
    if (auth.response) return auth.response;
    await ensureChangesTable(env);
    const rows = await env.DB.prepare(`SELECT id,title,status,branch_name,pull_request_url,created_at,updated_at
      FROM kv_koresh_change_proposals WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 50`).bind(auth.user.id).all();
    return json({ ok: true, proposals: rows.results || [] });
  } catch {
    return json({ ok: false, error: 'Не удалось загрузить список изменений.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ ok: false, error: 'Запрос отклонён.' }, 403);
    const auth = await requireOwner(request, env);
    if (auth.response) return auth.response;
    const length = Number(request.headers.get('Content-Length') || 0);
    if (length > 1200000) return json({ ok: false, error: 'Пакет изменений слишком большой.' }, 413);
    const body = await readJson(request);
    const title = String(body?.title || 'Изменения KORESH').trim().slice(0, 120);
    const input = Array.isArray(body?.changes) ? body.changes : [];
    if (JSON.stringify(input).length > 1000000) return json({ ok: false, error: 'Пакет изменений превышает 1 МБ.' }, 413);
    if (!input.length || input.length > 10) return json({ ok: false, error: 'Можно подготовить от 1 до 10 файлов за раз.' }, 400);

    const changes = [];
    const seen = new Set();
    for (const item of input) {
      const path = validProjectPath(item?.path);
      if (!path || !isEditablePath(path) || seen.has(path)) return json({ ok: false, error: 'Один из путей недопустим или повторяется.' }, 400);
      seen.add(path);
      const operation = item?.operation === 'delete' ? 'delete' : 'write';
      const content = operation === 'write' ? String(item?.content ?? '') : '';
      if (content.length > 300000) return json({ ok: false, error: 'Файл ' + path + ' превышает лимит 300 КБ.' }, 413);
      const encodedPath = path.split('/').map(encodeURIComponent).join('/');
      const current = await githubRequest(env, '/repos/' + REPO + '/contents/' + encodedPath + '?ref=' + BASE_BRANCH);
      if (current.error && current.status !== 404) return current.error;
      if (operation === 'delete' && current.status === 404) return json({ ok: false, error: 'Файл для удаления не найден: ' + path }, 404);
      changes.push({ path, operation, content, baseSha: current.data?.sha || null });
    }

    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    await ensureChangesTable(env);
    await env.DB.prepare(`INSERT INTO kv_koresh_change_proposals
      (id,owner_user_id,title,changes_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`)
      .bind(id, auth.user.id, title, JSON.stringify(changes), 'pending', now, now).run();
    await auditOwnerAction(env, auth.user.id, 'project.proposal.create', { id, paths: changes.map(x => x.path) });
    return json({ ok: true, proposal: { id, title, status: 'pending', changes: changes.map(x => ({ path: x.path, operation: x.operation, content: x.content })) } }, 201);
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось подготовить изменения.') }, 500);
  }
}

export async function onRequestPatch({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ ok: false, error: 'Запрос отклонён.' }, 403);
    const auth = await requireOwner(request, env);
    if (auth.response) return auth.response;
    const body = await readJson(request);
    if (body?.approved !== true) return json({ ok: false, error: 'Для отправки изменений требуется явное подтверждение владельца.' }, 400);
    const id = String(body?.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, error: 'Некорректный ID изменения.' }, 400);
    await ensureChangesTable(env);
    const proposal = await env.DB.prepare('SELECT * FROM kv_koresh_change_proposals WHERE id=? AND owner_user_id=?')
      .bind(id, auth.user.id).first();
    if (!proposal) return json({ ok: false, error: 'Изменение не найдено.' }, 404);
    if (proposal.status !== 'pending') return json({ ok: false, error: 'Это изменение уже обработано.' }, 409);

    const changes = JSON.parse(proposal.changes_json || '[]');
    const base = await githubRequest(env, '/repos/' + REPO + '/git/ref/heads/' + BASE_BRANCH);
    if (base.error) return base.error;
    const branchName = 'koresh-approved-' + id.slice(0, 8);
    const ref = await githubRequest(env, '/repos/' + REPO + '/git/refs', {
      method: 'POST',
      body: JSON.stringify({ ref: 'refs/heads/' + branchName, sha: base.data.object.sha })
    });
    if (ref.error && ref.status !== 422) return ref.error;
    if (ref.error && ref.status === 422) {
      const removed = await githubRequest(env, '/repos/' + REPO + '/git/refs/heads/' + branchName, { method: 'DELETE' });
      if (removed.error) return removed.error;
      const recreated = await githubRequest(env, '/repos/' + REPO + '/git/refs', {
        method: 'POST',
        body: JSON.stringify({ ref: 'refs/heads/' + branchName, sha: base.data.object.sha })
      });
      if (recreated.error) return recreated.error;
    }
    await env.DB.prepare('UPDATE kv_koresh_change_proposals SET branch_name=?,updated_at=? WHERE id=?')
      .bind(branchName, Math.floor(Date.now()/1000), id).run();

    for (const change of changes) {
      const path = validProjectPath(change.path);
      if (!path || !isEditablePath(path)) return json({ ok: false, error: 'Обнаружен запрещённый путь или неподдерживаемый тип файла в сохранённом предложении.' }, 400);
      const encodedPath = path.split('/').map(encodeURIComponent).join('/');
      const current = await githubRequest(env, '/repos/' + REPO + '/contents/' + encodedPath + '?ref=' + branchName);
      const exists = !current.error;
      if (current.error && current.status !== 404) return current.error;
      if (change.baseSha && (!exists || current.data.sha !== change.baseSha)) {
        return json({ ok: false, error: 'Файл изменился после подготовки предложения: ' + path + '. Открой его заново и подготовь изменения повторно.' }, 409);
      }
      if (!change.baseSha && exists) {
        return json({ ok: false, error: 'Файл уже появился после подготовки предложения: ' + path + '. Подготовь изменения повторно.' }, 409);
      }
      if (change.operation === 'delete') {
        if (!exists) return json({ ok: false, error: 'Не удалось удалить ' + path + ': файл не найден в ветке.' }, 409);
        const deleted = await githubRequest(env, '/repos/' + REPO + '/contents/' + encodedPath, {
          method: 'DELETE',
          body: JSON.stringify({ message: 'KORESH: delete ' + path, sha: current.data.sha, branch: branchName })
        });
        if (deleted.error) return deleted.error;
      } else {
        const payload = {
          message: 'KORESH: update ' + path,
          content: encodeGithubFile(change.content),
          branch: branchName
        };
        if (exists) payload.sha = current.data.sha;
        const saved = await githubRequest(env, '/repos/' + REPO + '/contents/' + encodedPath, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        if (saved.error) return saved.error;
      }
    }

    const pr = await githubRequest(env, '/repos/' + REPO + '/pulls', {
      method: 'POST',
      body: JSON.stringify({
        title: proposal.title,
        head: branchName,
        base: BASE_BRANCH,
        draft: true,
        body: '## Изменения, подготовленные KORESH\n\nВладелец подтвердил создание этого Pull Request. Проверьте diff и проверки перед объединением.\n\nФайлы:\n' + changes.map(x => '- ' + x.operation + ': `' + x.path + '`').join('\n')
      })
    });
    if (pr.error) return pr.error;

    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(`UPDATE kv_koresh_change_proposals SET status='pull_request_created',branch_name=?,pull_request_url=?,updated_at=? WHERE id=?`)
      .bind(branchName, pr.data.html_url, now, id).run();
    await auditOwnerAction(env, auth.user.id, 'project.proposal.approved', { id, branch: branchName, pullRequest: pr.data.html_url });
    return json({ ok: true, branch: branchName, pullRequest: pr.data.html_url, status: 'pull_request_created' });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось отправить изменения.') }, 500);
  }
}
