import { json, currentUser } from '../auth/_utils.js';

const CATALOG = {
  'wave-beast': { itemId: 'indicator-wave-beast', title: 'WAVE BEAST', file: 'KR_WaveBeast.ex5' },
  'pulse-riot': { itemId: 'indicator-pulse-riot', title: 'PULSE RIOT', file: 'KR_PulseRiot.ex5' },
  'trend-reaper': { itemId: 'indicator-trend-reaper', title: 'TREND REAPER', file: 'KR_TrendReaper.ex5' },
  'shadow-flow': { itemId: 'indicator-shadow-flow', title: 'SHADOW FLOW', file: 'KR_ShadowFlow.ex5' },
  'liquidity-ghost': { itemId: 'indicator-liquidity-ghost', title: 'LIQUIDITY GHOST', file: 'KR_LiquidityGhost.ex5' },
  'volt-rage': { itemId: 'indicator-volt-rage', title: 'VOLT RAGE', file: 'KR_VoltRage.ex5' },
  'reversal-chaos': { itemId: 'indicator-reversal-chaos', title: 'REVERSAL CHAOS', file: 'KR_ReversalChaos.ex5' },
  'breakout-beast': { itemId: 'indicator-breakout-beast', title: 'BREAKOUT BEAST', file: 'KR_BreakoutBeast.ex5' },
  'market-predator': { itemId: 'indicator-market-predator', title: 'MARKET PREDATOR', file: 'KR_MarketPredator.ex5' }
};

async function ensureAccessTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
}

export async function onRequestGet({ request, env, params }) {
  try {
    const slug = String(params?.slug || '').toLowerCase();
    const item = CATALOG[slug];
    if (!item) return json({ ok: false, error: 'Индикатор не найден.' }, 404);
    if (!env.DB) return json({ ok: false, error: 'База данных не подключена.' }, 503);
    if (!env.INDICATORS_BUCKET) return json({ ok: false, error: 'Хранилище индикаторов ещё не подключено.' }, 503);

    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Необходима авторизация.' }, 401);

    await ensureAccessTable(env);
    const grant = await env.DB.prepare(
      "SELECT id FROM kv_access_grants WHERE user_id=? AND item_type='indicator' AND item_id=? AND status='active' LIMIT 1"
    ).bind(user.id, item.itemId).first();
    if (!grant) return json({ ok: false, error: 'Сначала приобретите индикатор в магазине.' }, 403);

    const object = await env.INDICATORS_BUCKET.get(item.file);
    if (!object) return json({ ok: false, error: 'Файл индикатора пока не загружен в защищённое хранилище.' }, 404);

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('Content-Type', 'application/octet-stream');
    headers.set('Content-Disposition', 'attachment; filename="' + item.file + '"');
    headers.set('Cache-Control', 'private, no-store, max-age=0');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(object.body, { status: 200, headers });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось скачать индикатор.') }, 500);
  }
}
