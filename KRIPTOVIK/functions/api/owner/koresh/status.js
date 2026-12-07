import { json, currentUser, publicUser } from '../../auth/_utils.js';

const OWNER_LOGIN = 'nikosip2000';

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База данных не подключена.' }, 503);

    const user = await currentUser(request, env);
    if (!user) {
      return json({
        ok: true,
        mode: 'visitor',
        user: null,
        capabilities: { chat: true, clientSupport: true, siteEditor: false, ownerMemory: false }
      });
    }

    const isOwner = user.role === 'admin' && String(user.login || '').trim().toLowerCase() === OWNER_LOGIN;
    const accountType = String(user.account_type || '').trim().toLowerCase();
    const isManager = accountType === 'krменеджер' || accountType === 'manager';

    return json({
      ok: true,
      mode: isOwner ? 'owner' : isManager ? 'manager' : 'client',
      user: publicUser(user),
      capabilities: {
        chat: true,
        clientSupport: true,
        siteEditor: isOwner,
        ownerMemory: isOwner,
        managerWorkspace: isManager
      }
    });
  } catch {
    return json({ ok: false, error: 'Не удалось определить режим Кореша.' }, 500);
  }
}
