import { json, currentUser, readJson } from '../auth/_utils.js';

const UPGRADES = {
  magnet: { title: 'Магнит', base: 50, max: 5 },
  shield: { title: 'Защита', base: 60, max: 5 },
  multiplier: { title: 'Множитель', base: 100, max: 5 },
  boost: { title: 'Ускоритель', base: 80, max: 5 }
};

async function ensureTables(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS kv_kr_runs(run_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,started_at INTEGER NOT NULL,finished_at INTEGER,reward INTEGER NOT NULL DEFAULT 0,coins INTEGER NOT NULL DEFAULT 0,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_kr_runs_user_started ON kv_kr_runs(user_id,started_at)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS kv_kr_game_upgrades(user_id TEXT NOT NULL,upgrade_id TEXT NOT NULL,level INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,PRIMARY KEY(user_id,upgrade_id),FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)").run();
}

async function wallet(env, userId) {
  const row = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?").bind(userId).first();
  return Number(row?.balance || 0);
}

async function getUpgrades(env, userId) {
  const rows = await env.DB.prepare("SELECT upgrade_id,level FROM kv_kr_game_upgrades WHERE user_id=?").bind(userId).all();
  const levels = { magnet: 0, shield: 0, multiplier: 0, boost: 0 };
  for (const row of rows.results || []) if (Object.prototype.hasOwnProperty.call(levels, row.upgrade_id)) levels[row.upgrade_id] = Number(row.level || 0);
  return levels;
}

function utcDayStart() {
  const now = new Date();
  return Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
}

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База данных не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Необходима авторизация.' }, 401);
    await ensureTables(env);
    const [balance, upgrades, daily] = await Promise.all([
      wallet(env, user.id),
      getUpgrades(env, user.id),
      env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS earned FROM kv_kr_transactions WHERE user_id=? AND operation='game_reward' AND created_at>=?").bind(user.id, utcDayStart()).first()
    ]);
    return json({ ok: true, balance, upgrades, dailyEarned: Number(daily?.earned || 0), dailyLimit: 100, maxRunSeconds: 60 });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось загрузить KR RUN.') }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База данных не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Необходима авторизация.' }, 401);
    const body = await readJson(request);
    await ensureTables(env);
    const action = String(body.action || '');
    const now = Math.floor(Date.now() / 1000);

    if (action === 'start') {
      await env.DB.prepare("UPDATE kv_kr_runs SET finished_at=?,reward=0 WHERE user_id=? AND finished_at IS NULL AND started_at<?").bind(now, user.id, now - 300).run();
      const active = await env.DB.prepare("SELECT run_id FROM kv_kr_runs WHERE user_id=? AND finished_at IS NULL ORDER BY started_at DESC LIMIT 1").bind(user.id).first();
      if (active) return json({ ok: false, error: 'У тебя уже есть активный забег. Заверши его или подожди 5 минут.' }, 409);
      const runId = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO kv_kr_runs(run_id,user_id,started_at) VALUES(?,?,?)").bind(runId, user.id, now).run();
      return json({ ok: true, runId, startedAt: now, maxRunSeconds: 60, upgrades: await getUpgrades(env, user.id) });
    }

    if (action === 'finish') {
      const runId = String(body.runId || '').trim();
      const claimedCoins = Number(body.coins);
      if (!runId || !Number.isInteger(claimedCoins) || claimedCoins < 0 || claimedCoins > 500) return json({ ok: false, error: 'Некорректный результат забега.' }, 400);
      const run = await env.DB.prepare("SELECT run_id,started_at,finished_at FROM kv_kr_runs WHERE run_id=? AND user_id=?").bind(runId, user.id).first();
      if (!run) return json({ ok: false, error: 'Забег не найден.' }, 404);
      if (run.finished_at) return json({ ok: false, error: 'Награда за этот забег уже получена.' }, 409);
      const duration = now - Number(run.started_at);
      if (duration < 8) return json({ ok: false, error: 'Забег слишком короткий.' }, 400);
      if (duration > 180) return json({ ok: false, error: 'Время забега истекло. Начни новый.' }, 400);
      const allowedCoins = Math.min(24, Math.floor(duration / 2.5));
      const acceptedCoins = Math.min(claimedCoins, allowedCoins);
      const daily = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS earned FROM kv_kr_transactions WHERE user_id=? AND operation='game_reward' AND created_at>=?").bind(user.id, utcDayStart()).first();
      const remaining = Math.max(0, 100 - Number(daily?.earned || 0));
      const reward = Math.min(acceptedCoins, remaining);
      const ref = 'game:kr-run:' + runId;
      const update = env.DB.prepare("UPDATE kv_kr_runs SET finished_at=?,reward=?,coins=? WHERE run_id=? AND user_id=? AND finished_at IS NULL").bind(now, reward, acceptedCoins, runId, user.id);
      const credit = env.DB.prepare("INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT ?,?,?, 'game_reward',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_runs WHERE run_id=? AND user_id=? AND finished_at=? AND reward>0)").bind(crypto.randomUUID(), user.id, reward, 'KR RUN — награда за забег (' + acceptedCoins + ' монет)', ref, now, runId, user.id, now);
      const results = await env.DB.batch([update, credit]);
      if (!results?.[0]?.meta?.changes) return json({ ok: false, error: 'Этот забег уже был обработан.' }, 409);
      return json({ ok: true, coins: acceptedCoins, reward, balance: await wallet(env, user.id), dailyEarned: Number(daily?.earned || 0) + reward, dailyLimit: 100 });
    }

    if (action === 'buy') {
      const upgradeId = String(body.upgradeId || '');
      const config = UPGRADES[upgradeId];
      if (!config) return json({ ok: false, error: 'Неизвестное улучшение.' }, 400);
      const current = await env.DB.prepare("SELECT level FROM kv_kr_game_upgrades WHERE user_id=? AND upgrade_id=?").bind(user.id, upgradeId).first();
      const level = Number(current?.level || 0);
      if (level >= config.max) return json({ ok: false, error: 'Улучшение уже максимального уровня.' }, 409);
      const nextLevel = level + 1;
      const price = config.base * nextLevel;
      const ref = 'game-upgrade:' + user.id + ':' + upgradeId + ':' + nextLevel;
      const debit = env.DB.prepare("INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT ?,?,-?,'game_purchase',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=? AND NOT EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?) AND COALESCE((SELECT level FROM kv_kr_game_upgrades WHERE user_id=? AND upgrade_id=?),0)=?").bind(crypto.randomUUID(), user.id, price, 'KR RUN — ' + config.title + ', уровень ' + nextLevel, ref, now, user.id, price, ref, user.id, upgradeId, level);
      const upgrade = env.DB.prepare("INSERT INTO kv_kr_game_upgrades(user_id,upgrade_id,level,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?) ON CONFLICT(user_id,upgrade_id) DO UPDATE SET level=excluded.level,updated_at=excluded.updated_at").bind(user.id, upgradeId, nextLevel, now, ref);
      const results = await env.DB.batch([debit, upgrade]);
      if (!results?.[0]?.meta?.changes) return json({ ok: false, error: 'Недостаточно KR или уровень уже изменился. Обнови баланс.' }, 409);
      return json({ ok: true, upgradeId, level: nextLevel, price, balance: await wallet(env, user.id), upgrades: await getUpgrades(env, user.id) });
    }

    return json({ ok: false, error: 'Неизвестное действие.' }, 400);
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Ошибка KR RUN.') }, 500);
  }
}
