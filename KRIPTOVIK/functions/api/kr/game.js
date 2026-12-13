import { json, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';

const POINTS_PER_KR = 10000;
const DAILY_POINTS = 100;
const DAILY_QUESTS = [
  { id: 'daily-100', title: 'Первый импульс', description: 'Сделай 100 нажатий за день', target: 100, reward: 60 },
  { id: 'daily-250', title: 'Разогрев', description: 'Сделай 250 нажатий за день', target: 250, reward: 150 },
  { id: 'daily-750', title: 'Уверенный темп', description: 'Сделай 750 нажатий за день', target: 750, reward: 250 },
  { id: 'daily-1500', title: 'На полной скорости', description: 'Сделай 1 500 нажатий за день', target: 1500, reward: 450 },
  { id: 'daily-3000', title: 'Король тапов', description: 'Сделай 3 000 нажатий за день', target: 3000, reward: 700 },
  { id: 'daily-5000', title: 'Легендарный марафон', description: 'Сделай 5 000 нажатий за день', target: 5000, reward: 1200 }
];
const BOOSTS = {
  x2: { multiplier: 2, seconds: 300, cost: 3, title: 'ТУРБО x2 · 5 МИН', description: 'Удваивает очки на 5 минут' },
  x2long: { multiplier: 2, seconds: 900, cost: 7, title: 'ТУРБО x2 · 15 МИН', description: 'Долгий разгон: x2 на 15 минут' },
  x3: { multiplier: 3, seconds: 120, cost: 4, title: 'УЛЬТРА x3 · 2 МИН', description: 'Утраивает очки на 2 минуты' },
  x3long: { multiplier: 3, seconds: 300, cost: 9, title: 'УЛЬТРА x3 · 5 МИН', description: 'Утраивает очки на 5 минут' },
  x4: { multiplier: 4, seconds: 90, cost: 8, title: 'МЕГА x4 · 90 СЕК', description: 'Умножает очки в 4 раза на 90 секунд' },
  x4long: { multiplier: 4, seconds: 180, cost: 14, title: 'МЕГА x4 · 3 МИН', description: 'Мощный разгон x4 на 3 минуты' },
  x5: { multiplier: 5, seconds: 60, cost: 12, title: 'KR OVERDRIVE x5 · 1 МИН', description: 'Максимальный множитель на 60 секунд' },
  x5long: { multiplier: 5, seconds: 120, cost: 20, title: 'KR OVERDRIVE x5 · 2 МИН', description: 'Максимальная мощность на 2 минуты' }
};
const MISSIONS = [
  { id: 'tap-1000', title: 'Первый разгон', description: 'Набери 1 000 очков за всё время', target: 1000, reward: 1 },
  { id: 'tap-10000', title: 'На волне', description: 'Набери 10 000 очков за всё время', target: 10000, reward: 3 },
  { id: 'tap-50000', title: 'KR-легенда', description: 'Набери 50 000 очков за всё время', target: 50000, reward: 5 },
  { id: 'tap-100000', title: 'На орбите', description: 'Набери 100 000 очков за всё время', target: 100000, reward: 10 },
  { id: 'tap-250000', title: 'Золотой темп', description: 'Набери 250 000 очков за всё время', target: 250000, reward: 20 },
  { id: 'tap-500000', title: 'Повелитель KR', description: 'Набери 500 000 очков за всё время', target: 500000, reward: 35 },
  { id: 'tap-1000000', title: 'Легенда KR TAP', description: 'Набери 1 000 000 очков за всё время', target: 1000000, reward: 75 },
  { id: 'tap-2500000', title: 'Миллионер темпа', description: 'Набери 2 500 000 очков за всё время', target: 2500000, reward: 125 },
  { id: 'tap-5000000', title: 'Золотой чемпион', description: 'Набери 5 000 000 очков за всё время', target: 5000000, reward: 200 },
  { id: 'tap-10000000', title: 'Повелитель монеты', description: 'Набери 10 000 000 очков за всё время', target: 10000000, reward: 350 },
  { id: 'tap-25000000', title: 'KR TAP бессмертный', description: 'Набери 25 000 000 очков за всё время', target: 25000000, reward: 750 },
  { id: 'tap-50000000', title: 'Император KR', description: 'Набери 50 000 000 очков за всё время', target: 50000000, reward: 1200 },
  { id: 'tap-100000000', title: 'Легенда экосистемы', description: 'Набери 100 000 000 очков за всё время', target: 100000000, reward: 2500 },
  { id: 'tap-250000000', title: 'Золотая эпоха', description: 'Набери 250 000 000 очков за всё время', target: 250000000, reward: 5000 },
  { id: 'tap-500000000', title: 'Властелин KR', description: 'Набери 500 000 000 очков за всё время', target: 500000000, reward: 10000 }
];
const HERO_LEVELS = [
  {level:1,title:'KR-стажёр',description:'Автоматически добывает 100 очков в час',cost:5,rate:100,icon:'🧑‍🚀'},
  {level:2,title:'KR-оператор',description:'Автоматически добывает 300 очков в час',cost:15,rate:300,icon:'🛰️'},
  {level:3,title:'KR-инженер',description:'Автоматически добывает 800 очков в час',cost:40,rate:800,icon:'🛠️'},
  {level:4,title:'KR-магнат',description:'Автоматически добывает 2 000 очков в час',cost:100,rate:2000,icon:'💼'},
  {level:5,title:'KR-стратег',description:'Автоматически добывает 4 500 очков в час',cost:250,rate:4500,icon:'🧠'},
  {level:6,title:'KR-архитектор',description:'Автоматически добывает 9 000 очков в час',cost:600,rate:9000,icon:'🏗️'},
  {level:7,title:'KR-легенда',description:'Автоматически добывает 18 000 очков в час',cost:1400,rate:18000,icon:'👑'},
  {level:8,title:'KR-император',description:'Автоматически добывает 36 000 очков в час',cost:3200,rate:36000,icon:'🌟'}
];
const SKINS = [
  { id: 'classic', title: 'Классика KR', description: 'Фирменное золотое свечение', cost: 0, filter: 'none' },
  { id: 'emerald', title: 'Изумруд', description: 'Глубокое зелёное сияние', cost: 8, filter: 'hue-rotate(75deg) saturate(1.25)' },
  { id: 'ice', title: 'Ледяная', description: 'Холодное голубое свечение', cost: 12, filter: 'hue-rotate(165deg) saturate(1.2)' },
  { id: 'ruby', title: 'Рубин', description: 'Яркий красный оттенок', cost: 18, filter: 'hue-rotate(285deg) saturate(1.35)' },
  { id: 'amethyst', title: 'Аметист', description: 'Фиолетовый стиль', cost: 25, filter: 'hue-rotate(225deg) saturate(1.3)' },
  { id: 'obsidian', title: 'Обсидиан', description: 'Тёмный премиальный вид', cost: 40, filter: 'brightness(.72) contrast(1.25) saturate(.75)' }
];
const now = () => Math.floor(Date.now() / 1000);
const dayKey = () => new Date().toISOString().slice(0, 10);

function maxColumnExpression(columns, candidates, fallback) {
  const found = candidates.filter(name => columns.has(name)).map(name => `COALESCE(${name},0)`);
  if (!found.length) return fallback;
  return found.length === 1 ? found[0] : `MAX(${found.join(',')})`;
}
async function tableColumns(db, table) {
  const exists = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
  if (!exists) return null;
  const info = await db.prepare(`PRAGMA table_info("${table}")`).all();
  return new Set((info.results || []).map(row => row.name));
}
async function ensureTablesOnce(env) {
  await ensureKREconomy(env);
  const db = env.DB;
  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_state_v2(
    user_id TEXT PRIMARY KEY, points_total INTEGER NOT NULL DEFAULT 0,
    day_key TEXT NOT NULL DEFAULT '', day_points INTEGER NOT NULL DEFAULT 0,
    daily_kr_paid INTEGER NOT NULL DEFAULT 0, energy INTEGER NOT NULL DEFAULT 1000,
    energy_updated INTEGER NOT NULL DEFAULT 0, tap_power INTEGER NOT NULL DEFAULT 1,
    energy_max INTEGER NOT NULL DEFAULT 1000, regen_seconds INTEGER NOT NULL DEFAULT 2,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_claims_v2(
    claim_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, claim_type TEXT NOT NULL,
    reward INTEGER NOT NULL DEFAULT 0, processed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_kr_game_claims_v2_user ON kv_kr_game_claims_v2(user_id,created_at)').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_kr_game_claims_v2_user_type ON kv_kr_game_claims_v2(user_id,claim_type)').run();
  const stateV2 = await tableColumns(db, 'kv_kr_game_state_v2');
  if (!stateV2?.has('day_taps')) await db.prepare('ALTER TABLE kv_kr_game_state_v2 ADD COLUMN day_taps INTEGER NOT NULL DEFAULT 0').run();
  if (!stateV2?.has('total_taps')) await db.prepare('ALTER TABLE kv_kr_game_state_v2 ADD COLUMN total_taps INTEGER NOT NULL DEFAULT 0').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_profile_v3(
    user_id TEXT PRIMARY KEY, streak_days INTEGER NOT NULL DEFAULT 0,
    last_daily_day TEXT NOT NULL DEFAULT '', boost_until INTEGER NOT NULL DEFAULT 0,
    boost_multiplier INTEGER NOT NULL DEFAULT 1, burned_kr INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  const profileCols=await tableColumns(db,'kv_kr_game_profile_v3');
  if(!profileCols?.has('burned_kr')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN burned_kr INTEGER NOT NULL DEFAULT 0').run();
  if(!profileCols?.has('active_skin')) await db.prepare("ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN active_skin TEXT NOT NULL DEFAULT 'classic'").run();
  if(!profileCols?.has('combo_count')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN combo_count INTEGER NOT NULL DEFAULT 0').run();
  if(!profileCols?.has('last_tap_at')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN last_tap_at INTEGER NOT NULL DEFAULT 0').run();
  if(!profileCols?.has('hero_level')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN hero_level INTEGER NOT NULL DEFAULT 0').run();
  if(!profileCols?.has('hero_last_collect')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN hero_last_collect INTEGER NOT NULL DEFAULT 0').run();
  if(!profileCols?.has('combo_bonus')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN combo_bonus INTEGER NOT NULL DEFAULT 0').run();
  if(!profileCols?.has('hero_storage_hours')) await db.prepare('ALTER TABLE kv_kr_game_profile_v3 ADD COLUMN hero_storage_hours INTEGER NOT NULL DEFAULT 8').run();
  await db.prepare('INSERT OR IGNORE INTO kv_kr_game_profile_v3(user_id,updated_at) SELECT id,? FROM kv_users').bind(now()).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_heroes(
    user_id TEXT NOT NULL, hero_level INTEGER NOT NULL, damage INTEGER NOT NULL DEFAULT 1,
    speed_ms INTEGER NOT NULL DEFAULT 3350, power_level INTEGER NOT NULL DEFAULT 1,
    speed_level INTEGER NOT NULL DEFAULT 1, last_attack_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,hero_level),
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await db.prepare(`INSERT OR IGNORE INTO kv_kr_game_heroes(user_id,hero_level,updated_at)
    SELECT p.user_id,h.level,? FROM kv_kr_game_profile_v3 p
    JOIN (SELECT 1 AS level UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8) h
    ON h.level<=p.hero_level`).bind(now()).run();

  // Migrate old game progress without changing or deleting any legacy rows.
  const legacyState = await tableColumns(db, 'kv_kr_game_state');
  if (legacyState?.has('user_id')) {
    const points = maxColumnExpression(legacyState, ['points_total','score'], '0');
    const dailyPoints = maxColumnExpression(legacyState, ['day_points','daily_points'], '0');
    const dailyPaid = maxColumnExpression(legacyState, ['daily_kr_paid','daily_mined_kr'], '0');
    const tapPower = maxColumnExpression(legacyState, ['tap_power','power'], '1');
    const energyMax = maxColumnExpression(legacyState, ['energy_max','max_energy'], '1000');
    const energyUpdated = maxColumnExpression(legacyState, ['energy_updated','last_energy_at'], '0');
    const dayExpr = legacyState.has('day_key') && legacyState.has('day')
      ? "COALESCE(NULLIF(day,''),NULLIF(day_key,''),'')"
      : legacyState.has('day_key') ? "COALESCE(day_key,'')"
      : legacyState.has('day') ? "COALESCE(day,'')" : "''";
    const energy = legacyState.has('energy') ? 'COALESCE(energy,1000)' : '1000';
    const regen = legacyState.has('regen_seconds') ? 'COALESCE(regen_seconds,2)' : '2';
    await db.prepare(`INSERT OR IGNORE INTO kv_kr_game_state_v2
      (user_id,points_total,day_key,day_points,daily_kr_paid,energy,energy_updated,tap_power,energy_max,regen_seconds)
      SELECT user_id,${points},${dayExpr},
        CASE WHEN ${dayExpr}=? THEN ${dailyPoints} ELSE 0 END,
        CASE WHEN ${dayExpr}=? THEN ${dailyPaid} ELSE 0 END,
        ${energy},COALESCE(${energyUpdated},?),${tapPower},${energyMax},${regen}
      FROM kv_kr_game_state WHERE user_id IS NOT NULL`)
      .bind(dayKey(),dayKey(),now()).run();
  }

  // Older releases used id/task_id and imposed a required task_id column.
  // Keep that table intact; copy its history into the new compatible claims table.
  const legacyClaims = await tableColumns(db, 'kv_kr_game_claims');
  if (legacyClaims?.has('claim_id') && legacyClaims.has('user_id') && legacyClaims.has('claim_type')) {
    const reward = legacyClaims.has('reward') ? 'COALESCE(reward,0)' : '0';
    const processed = legacyClaims.has('processed') ? 'COALESCE(processed,1)' : '1';
    const created = legacyClaims.has('created_at') ? 'COALESCE(created_at,0)' : '0';
    await db.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
      SELECT claim_id,user_id,claim_type,${reward},${processed},${created}
      FROM kv_kr_game_claims WHERE claim_id IS NOT NULL AND claim_id<>''`).run();
  } else if (legacyClaims?.has('id') && legacyClaims.has('user_id') && legacyClaims.has('task_id')) {
    const reward = legacyClaims.has('reward') ? 'COALESCE(reward,0)' : '0';
    const created = legacyClaims.has('created_at') ? 'COALESCE(created_at,0)' : '0';
    await db.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
      SELECT 'legacy:'||id,user_id,'legacy:'||task_id,${reward},1,${created}
      FROM kv_kr_game_claims WHERE id IS NOT NULL AND user_id IS NOT NULL`).run();
  }
  await db.prepare(`INSERT OR IGNORE INTO kv_kr_game_state_v2(user_id,day_key,energy_updated)
    SELECT id,?,? FROM kv_users`).bind(dayKey(),now()).run();
}
let tablesReadyPromise=null;
async function ensureTables(env){
  if(!tablesReadyPromise){
    tablesReadyPromise=ensureTablesOnce(env).catch(error=>{
      tablesReadyPromise=null;
      throw error;
    });
  }
  return tablesReadyPromise;
}
async function loadState(env, userId) {
  const t = now(), day = dayKey();
  await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_state_v2(user_id,day_key,energy_updated)
    VALUES(?,?,?)`).bind(userId, day, t).run();
  await env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET day_key=?,day_points=0,daily_kr_paid=0,day_taps=0
    WHERE user_id=? AND day_key<>?`).bind(day,userId,day).run();
  await env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET energy=MIN(energy_max,energy+MAX(0,CAST((?-energy_updated)/MAX(1,regen_seconds) AS INTEGER))), energy_updated=CASE WHEN energy+MAX(0,CAST((?-energy_updated)/MAX(1,regen_seconds) AS INTEGER))>=energy_max THEN ? ELSE energy_updated+MAX(0,CAST((?-energy_updated)/MAX(1,regen_seconds) AS INTEGER))*MAX(1,regen_seconds) END WHERE user_id=?`).bind(t,t,t,t,userId).run();
  return await env.DB.prepare('SELECT * FROM kv_kr_game_state_v2 WHERE user_id=?').bind(userId).first();
}
async function snapshot(env,userId) {
  const s=await loadState(env,userId);
  const bal=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(userId).first();
  const claims=await env.DB.prepare("SELECT claim_type FROM kv_kr_game_claims_v2 WHERE user_id=? AND processed=1 AND (claim_type LIKE 'daily:%' OR claim_type LIKE 'dailyquest:%' OR claim_type LIKE 'mission:%' OR claim_type LIKE 'skin:%')").bind(userId).all();
  const claimed=new Set((claims.results||[]).map(x=>x.claim_type));
  const profile=await env.DB.prepare('SELECT * FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(userId).first();
  const heroRows=await env.DB.prepare('SELECT hero_level,damage,speed_ms,power_level,speed_level,last_attack_at FROM kv_kr_game_heroes WHERE user_id=? ORDER BY hero_level').bind(userId).all();
  const heroByLevel=new Map((heroRows.results||[]).map(h=>[Number(h.hero_level),h]));
  const hiredHeroes=HERO_LEVELS.map(h=>{
    const row=heroByLevel.get(h.level);
    return {...h,unlocked:!!row,current:Number(profile?.hero_level||0)===h.level,
      damage:Number(row?.damage||1),speedMs:Number(row?.speed_ms||3350),
      powerLevel:Number(row?.power_level||1),speedLevel:Number(row?.speed_level||1),
      attackRate:row?Math.round(3600000/Math.max(700,Number(row.speed_ms||3350))):0};
  });
  const t=now();
  const boostActive=Number(profile?.boost_until||0)>t;
  const points=Number(s.points_total);
  return {ok:true,state:{
    level:Math.floor(points/5000)+1,xp:points%5000,xpNext:5000,
    energy:Number(s.energy||0),energyMax:Number(s.energy_max||1000),regenSeconds:Number(s.regen_seconds||2),energyPercent:Math.round(Number(s.energy||0)/Math.max(1,Number(s.energy_max||1000))*100),
    totalTaps:Number(s.total_taps||0),dayTaps:Number(s.day_taps||0),
    streakDays:Number(profile?.streak_days||0),
    boostUntil:boostActive?Number(profile.boost_until):0,
    boostMultiplier:boostActive?Number(profile.boost_multiplier||1):1,
    burnedKR:Math.trunc(Number(profile?.burned_kr||0)),
    comboCount:Number(profile?.last_tap_at||0)>=t-4?Number(profile?.combo_count||0):0,
    comboBonus:Math.max(0,Math.min(3,Number(profile?.combo_bonus||0))),
    comboMultiplier:Math.min(5,1+Math.floor((Number(profile?.last_tap_at||0)>=t-4?Number(profile?.combo_count||0):0)/10)+Math.max(0,Math.min(3,Number(profile?.combo_bonus||0)))),
    heroStorageHours:Math.max(8,Math.min(24,Number(profile?.hero_storage_hours||8))),
    heroes:hiredHeroes,
    activeSkin:SKINS.some(x=>x.id===profile?.active_skin)?profile.active_skin:'classic',
    heroLevel:Math.max(0,Math.min(8,Number(profile?.hero_level||0))),
    heroRate:hiredHeroes.filter(h=>h.unlocked).reduce((sum,h)=>sum+Math.floor(h.damage*3600000/Math.max(700,h.speedMs)),0),
    heroNext:HERO_LEVELS[Math.max(0,Math.min(8,Number(profile?.hero_level||0))) ]||null,
    heroReadyAt:Number(profile?.hero_last_collect||t),
    heroPending:0,
    skins:SKINS.map(x=>({...x,owned:x.id==='classic'||claimed.has('skin:'+x.id)})),
    dailyQuests:DAILY_QUESTS.map(q=>({...q,done:claimed.has('dailyquest:'+s.day_key+':'+q.id),ready:Number(s.day_taps||0)>=q.target})),
    boosts:Object.entries(BOOSTS).map(([id,b])=>({id,...b,active:boostActive})),
    points:Number(s.points_total),today:Number(s.day_points),
    tapPower:Number(s.tap_power),dailyClaimed:claimed.has('daily:'+s.day_key),
    missions:MISSIONS.map(m=>({...m,done:claimed.has('mission:'+m.id),ready:Number(s.points_total)>=m.target}))
  },balance:Math.trunc(Number(bal?.balance||0)),serverTime:t};
}
export async function onRequestGet({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env); if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await ensureTables(env);
    return json(await snapshot(env,user.id));
  } catch(e) { return json({ok:false,error:String(e?.message||'Не удалось загрузить KR TAP.')},500); }
}
export async function onRequestPost({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env); if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await ensureTables(env);
    const body=await request.json().catch(()=>({}));
    const action=String(body.action||'');
    const t=now(),day=dayKey();
    let state=await loadState(env,user.id);
    if(action==='tap') {
      const count=Math.max(1,Math.min(50,Math.trunc(Number(body.count)||1)));
      const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
      if(!requestId)return json({ok:false,error:'Нет идентификатора нажатия.'},400);
      const claimId='tap:'+user.id+':'+requestId;
      const previousClaim=await env.DB.prepare('SELECT processed FROM kv_kr_game_claims_v2 WHERE claim_id=?').bind(claimId).first();
      if(Number(previousClaim?.processed||0)===1)return json({ok:true,duplicate:true,...await snapshot(env,user.id)});
      if(count>Number(state.energy||0))return json({...await snapshot(env,user.id),ok:false,error:'Энергия закончилась. Она автоматически восстанавливается.'},409);
      const profile=await env.DB.prepare('SELECT boost_until,boost_multiplier,combo_count,last_tap_at,combo_bonus FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      const multiplier=Number(profile?.boost_until||0)>t?Math.max(1,Math.min(5,Number(profile.boost_multiplier)||1)):1;
      const comboBefore=Number(profile?.last_tap_at||0)>=t-4?Number(profile?.combo_count||0):0;
      const comboAfter=comboBefore+count;
      const comboBonus=Math.max(0,Math.min(3,Number(profile?.combo_bonus||0)));
      const comboMultiplier=Math.min(5,1+Math.floor(comboAfter/10)+comboBonus);
      const pointsEarned=count*Number(state.tap_power)*multiplier*comboMultiplier;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
          SELECT ?,?,'tap',0,0,? WHERE (SELECT energy FROM kv_kr_game_state_v2 WHERE user_id=?)>=?`).bind(claimId,user.id,t,user.id,count),
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET
          points_total=points_total+CAST(? AS INTEGER),day_points=day_points+CAST(? AS INTEGER),day_taps=day_taps+?,total_taps=total_taps+?,energy=energy-?,energy_updated=?
          WHERE user_id=? AND day_key=? AND energy>=? AND EXISTS(
            SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)`)
          .bind(pointsEarned,pointsEarned,count,count,count,t,user.id,day,count,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),user_id,CAST(day_points/? AS INTEGER) - daily_kr_paid,'reward',
          'Награда KR TAP за майнинг','kr-game-mining:'||user_id||':'||day_key||':'||CAST(day_points/? AS INTEGER),?
          FROM kv_kr_game_state_v2 WHERE user_id=? AND day_points>=? AND CAST(day_points/? AS INTEGER)>daily_kr_paid`)
          .bind(POINTS_PER_KR,POINTS_PER_KR,t,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET daily_kr_paid=CAST(day_points/? AS INTEGER)
          WHERE user_id=? AND daily_kr_paid<CAST(day_points/? AS INTEGER)`)
          .bind(POINTS_PER_KR,user.id,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET combo_count=?,last_tap_at=?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)').bind(comboAfter,t,t,user.id,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[1]?.meta?.changes) {
        const exists=await env.DB.prepare('SELECT processed FROM kv_kr_game_claims_v2 WHERE claim_id=?').bind(claimId).first();
        if(exists?.processed===1)return json({ok:true,duplicate:true,...await snapshot(env,user.id)});
        return json({...await snapshot(env,user.id),ok:false,error:'Нажатие не удалось сохранить. Повтори попытку.'},409);
      }
      return json({ok:true,...await snapshot(env,user.id)});
    }
    if(action==='daily') {
      const claimId='daily:'+user.id+':'+day;
      const profile=await env.DB.prepare('SELECT streak_days,last_daily_day FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      const yesterday=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
      const streak=String(profile?.last_daily_day||'')===yesterday?Number(profile.streak_days||0)+1:1;
      const dailyReward=DAILY_POINTS+Math.min(6,Math.max(0,streak-1))*25;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,?,0,0,?)`).bind(claimId,user.id,'daily:'+day,t),
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET points_total=points_total+?,day_points=day_points+?
          WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)`)
          .bind(dailyReward,dailyReward,user.id,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),user_id,CAST(day_points/? AS INTEGER)-daily_kr_paid,'reward',
          'Награда KR за ежедневный бонус KR TAP',
          'kr-game-mining:'||user_id||':'||day_key||':'||CAST(day_points/? AS INTEGER),?
          FROM kv_kr_game_state_v2 WHERE user_id=? AND day_points>=? AND CAST(day_points/? AS INTEGER)>daily_kr_paid`)
          .bind(POINTS_PER_KR,POINTS_PER_KR,t,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET daily_kr_paid=CAST(day_points/? AS INTEGER)
          WHERE user_id=? AND daily_kr_paid<CAST(day_points/? AS INTEGER)`)
          .bind(POINTS_PER_KR,user.id,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET streak_days=?,last_daily_day=?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)')
          .bind(streak,day,t,user.id,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[0]?.meta?.changes || !results?.[1]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Ежедневная награда уже получена.'},409);
      return json({ok:true,dailyReward,...await snapshot(env,user.id)});
    }
    if(action==='dailyQuest') {
      const quest=DAILY_QUESTS.find(q=>q.id===String(body.questId||''));
      if(!quest)return json({ok:false,error:'Задание не найдено.'},400);
      state=await loadState(env,user.id);
      if(Number(state.day_taps||0)<quest.target)return json({...await snapshot(env,user.id),ok:false,error:'Сначала выполни задание.'},409);
      const claimId='dailyquest:'+user.id+':'+day+':'+quest.id;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at) VALUES(?,?,?,?,0,?)`).bind(claimId,user.id,'dailyquest:'+day+':'+quest.id,quest.reward,t),
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET points_total=points_total+? WHERE user_id=? AND day_taps>=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)').bind(quest.reward,user.id,quest.target,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Это задание уже получено.'},409);
      return json({ok:true,questReward:quest.reward,...await snapshot(env,user.id)});
    }
    if(action==='boost') {
      const boost=BOOSTS[String(body.boostId||'')];
      const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
      if(!boost||!requestId)return json({ok:false,error:'Ускорение не найдено.'},400);
      const ref='kr-game-boost:'+user.id+':'+requestId;
      const claimId='boost:'+user.id+':'+requestId;
      const burnDescription='Ускорение KR TAP: '+boost.title;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,?,0,0,?)`).bind(claimId,user.id,'boost:'+boost.id,t),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,-?,'burn',?,?,? WHERE
          (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?
          AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)`)
          .bind(user.id,boost.cost,'СЖИГАНИЕ KR • '+burnDescription,ref,t,user.id,boost.cost,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,?,'KR TAP',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`)
          .bind(user.id,boost.cost,burnDescription,ref,t,ref),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET boost_until=MAX(boost_until,?)+?,boost_multiplier=CASE WHEN boost_until>? THEN MAX(boost_multiplier,?) ELSE ? END,burned_kr=burned_kr+?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?) AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)')
          .bind(t,boost.seconds,t,boost.multiplier,boost.multiplier,boost.cost,t,user.id,ref,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0 AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)')
          .bind(claimId,ref)
      ]);
      if(!results?.[1]?.meta?.changes||!results?.[3]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Недостаточно KR для ускорения или операция уже обработана.'},409);
      return json({ok:true,boostStarted:true,...await snapshot(env,user.id)});
    }
    if(action==='mission') {
      const mission=MISSIONS.find(m=>m.id===String(body.missionId||''));
      if(!mission)return json({ok:false,error:'Задание не найдено.'},400);
      state=await loadState(env,user.id);
      if(Number(state.points_total)<mission.target)return json({...await snapshot(env,user.id),ok:false,error:'Сначала выполни условие задания.'},409);
      const claimId='mission:'+user.id+':'+mission.id;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,?,?,1,?)`).bind(claimId,user.id,'mission:'+mission.id,mission.reward,t),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,?, 'reward',?,?,? WHERE EXISTS(
            SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=1 AND created_at=?)
          AND (SELECT points_total FROM kv_kr_game_state_v2 WHERE user_id=?)>=?`)
          .bind(user.id,mission.reward,'Награда за задание KR TAP: '+mission.title,'kr-game-mission:'+user.id+':'+mission.id,t,claimId,t,user.id,mission.target)
      ]);
      if(!results?.[0]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Это задание уже получено.'},409);
      return json({ok:true,missionReward:mission.reward,...await snapshot(env,user.id)});
    }
    if(action==='refill') {
      const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
      if(!requestId)return json({ok:false,error:'Нет идентификатора операции.'},400);
      const price=2,ref='kr-game-refill:'+user.id+':'+requestId,description='Мгновенное восстановление энергии KR TAP';
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,-?,'burn',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`).bind(user.id,price,'СЖИГАНИЕ KR • '+description,ref,t,user.id,price),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,?,'KR TAP',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`).bind(user.id,price,description,ref,t,ref),
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET energy=energy_max,energy_updated=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(t,user.id,ref),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET burned_kr=burned_kr+?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(price,t,user.id,ref)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[2]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Недостаточно KR или восстановление уже обработано.'},409);
      return json({ok:true,spentKR:price,...await snapshot(env,user.id)});
    }
    if(action==='heroUpgrade') {
      const current=await env.DB.prepare('SELECT hero_level FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      const level=Math.max(0,Math.min(8,Number(current?.hero_level||0)));
      const next=HERO_LEVELS[level];
      if(!next)return json({...await snapshot(env,user.id),ok:false,error:'Все герои уже наняты.'},409);
      const ref='kr-game-hero:'+user.id+':'+next.level;
      const description='Найм героя KR TAP: '+next.title;
      const results=await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,-?,'burn',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=? AND NOT EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)").bind(user.id,next.cost,'СЖИГАНИЕ KR • '+description,ref,t,user.id,next.cost,ref),
        env.DB.prepare("INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,?,'KR TAP',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)").bind(user.id,next.cost,description,ref,t,ref),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET hero_level=?,hero_last_collect=CASE WHEN hero_level=0 THEN ? ELSE hero_last_collect END,burned_kr=burned_kr+?,updated_at=? WHERE user_id=? AND hero_level=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(next.level,t,next.cost,t,user.id,level,ref)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[2]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Недостаточно KR или герой уже нанят.'},409);
      await env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_heroes(user_id,hero_level,updated_at) VALUES(?,?,?)').bind(user.id,next.level,t).run();
      return json({ok:true,heroHired:next.title,...await snapshot(env,user.id)});
    }
    if(action==='heroHit') {
      const heroId=Math.max(1,Math.min(8,Math.trunc(Number(body.heroId)||0)));
      const hero=await env.DB.prepare('SELECT damage,speed_ms,last_attack_at FROM kv_kr_game_heroes WHERE user_id=? AND hero_level=?').bind(user.id,heroId).first();
      if(!hero)return json({ok:false,error:'Герой ещё не нанят.'},404);
      const interval=Math.max(700,Math.min(10000,Number(hero.speed_ms)||3350));
      const hit=await env.DB.prepare('UPDATE kv_kr_game_heroes SET last_attack_at=?,updated_at=? WHERE user_id=? AND hero_level=? AND last_attack_at<=?').bind(t,t,user.id,heroId,t-interval).run();
      if(!hit?.meta?.changes)return json({ok:true,hit:false,...await snapshot(env,user.id)});
      const damage=Math.max(1,Math.trunc(Number(hero.damage)||1));
      const results=await env.DB.batch([
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET points_total=points_total+?,day_points=day_points+? WHERE user_id=?').bind(damage,damage,user.id),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),user_id,CAST(day_points/? AS INTEGER)-daily_kr_paid,'reward',
          'Награда KR TAP за удар героя','kr-game-mining:'||user_id||':'||day_key||':'||CAST(day_points/? AS INTEGER),?
          FROM kv_kr_game_state_v2 WHERE user_id=? AND day_points>=? AND CAST(day_points/? AS INTEGER)>daily_kr_paid`).bind(POINTS_PER_KR,POINTS_PER_KR,t,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET daily_kr_paid=CAST(day_points/? AS INTEGER) WHERE user_id=? AND daily_kr_paid<CAST(day_points/? AS INTEGER)').bind(POINTS_PER_KR,user.id,POINTS_PER_KR)
      ]);
      if(!results?.[0]?.meta?.changes)return json({ok:false,error:'Не удалось начислить удар героя.'},500);
      return json({ok:true,heroHit:heroId,heroPoints:damage,...await snapshot(env,user.id)});
    }
    if(action==='heroStatUpgrade') {
      const heroId=Math.max(1,Math.min(8,Math.trunc(Number(body.heroId)||0))),stat=String(body.stat||'');
      const hero=await env.DB.prepare('SELECT damage,speed_ms,power_level,speed_level FROM kv_kr_game_heroes WHERE user_id=? AND hero_level=?').bind(user.id,heroId).first();
      if(!hero)return json({ok:false,error:'Герой ещё не нанят.'},404);
      let price=0,description='',updateSql='',args=[];
      if(stat==='power'){
        const level=Math.max(1,Number(hero.power_level)||1);price=Math.max(1,Math.trunc(3*Math.pow(level,1.55)));
        description='сила удара героя '+heroId+' · уровень '+(level+1);
        updateSql='UPDATE kv_kr_game_heroes SET damage=damage+1,power_level=power_level+1,updated_at=? WHERE user_id=? AND hero_level=? AND power_level=?';args=[t,user.id,heroId,level];
      } else if(stat==='speed'){
        const level=Math.max(1,Number(hero.speed_level)||1);
        if(Number(hero.speed_ms)<=700)return json({...await snapshot(env,user.id),ok:false,error:'Скорость атак этого героя уже максимальная.'},409);
        price=Math.max(1,Math.trunc(4*Math.pow(level,1.6)));description='скорость атак героя '+heroId+' · уровень '+(level+1);
        updateSql='UPDATE kv_kr_game_heroes SET speed_ms=MAX(700,speed_ms-250),speed_level=speed_level+1,updated_at=? WHERE user_id=? AND hero_level=? AND speed_level=? AND speed_ms>700';args=[t,user.id,heroId,level];
      } else return json({ok:false,error:'Тип улучшения героя не найден.'},400);
      const nextLevel=stat==='power'?Number(hero.power_level)+1:Number(hero.speed_level)+1;
      const ref='kr-game-hero-upgrade:'+user.id+':'+heroId+':'+stat+':'+nextLevel;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,-?,'burn',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`).bind(user.id,price,'СЖИГАНИЕ KR • Прокачка героя: '+description,ref,t,user.id,price),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,?,'KR TAP',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`).bind(user.id,price,description,ref,t,ref),
        env.DB.prepare(updateSql+' AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(...args,ref),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET burned_kr=burned_kr+?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(price,t,user.id,ref)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[2]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Недостаточно KR или улучшение уже куплено.'},409);
      return json({ok:true,heroUpgrade:stat,spentKR:price,...await snapshot(env,user.id)});
    }
    if(action==='heroCollect') {
      return json({ok:false,error:'Сбор больше не нужен: герои начисляют очки автоматически.'},410);
      const profile=await env.DB.prepare('SELECT hero_level,hero_last_collect FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      const level=Math.max(0,Math.min(8,Number(profile?.hero_level||0)));
      const rate=HERO_LEVELS[level-1]?.rate||0;
      if(!rate)return json({...await snapshot(env,user.id),ok:false,error:'Сначала найми героя.'},409);
      const previous=Math.max(0,Number(profile?.hero_last_collect||t));
      const storage=await env.DB.prepare('SELECT hero_storage_hours FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      const earned=Math.floor(Math.min(Math.max(8,Math.min(24,Number(storage?.hero_storage_hours||8)))*3600,Math.max(0,t-previous))*rate/3600);
      if(earned<1)return json({...await snapshot(env,user.id),ok:false,error:'Герой ещё собирает очки. Загляни чуть позже.'},409);
      const claimId='hero:'+user.id+':'+previous;
      const results=await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at) VALUES(?,?,?,?,0,?)').bind(claimId,user.id,'hero:'+previous,earned,t),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET hero_last_collect=?,updated_at=? WHERE user_id=? AND hero_last_collect=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)').bind(t,t,user.id,previous,claimId),
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET points_total=points_total+?,day_points=day_points+? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_profile_v3 WHERE user_id=? AND hero_last_collect=? ) AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)').bind(earned,earned,user.id,user.id,t,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),user_id,CAST(day_points/? AS INTEGER)-daily_kr_paid,'reward','Награда KR TAP за пассивный доход героя',
          'kr-game-mining:'||user_id||':'||day_key||':'||CAST(day_points/? AS INTEGER),?
          FROM kv_kr_game_state_v2 WHERE user_id=? AND day_points>=? AND CAST(day_points/? AS INTEGER)>daily_kr_paid`).bind(POINTS_PER_KR,POINTS_PER_KR,t,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET daily_kr_paid=CAST(day_points/? AS INTEGER) WHERE user_id=? AND daily_kr_paid<CAST(day_points/? AS INTEGER)').bind(POINTS_PER_KR,user.id,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes||!results?.[2]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Доход уже собран или не удалось сохранить.'},409);
      return json({ok:true,heroEarned:earned,...await snapshot(env,user.id)});
    }
    if(action==='skin') {
      const skin=SKINS.find(x=>x.id===String(body.skinId||''));
      if(!skin)return json({ok:false,error:'Облик монеты не найден.'},400);
      const claimId='skin:'+skin.id;
      const owned=skin.id==='classic'||!!(await env.DB.prepare('SELECT 1 AS yes FROM kv_kr_game_claims_v2 WHERE user_id=? AND claim_type=? AND processed=1').bind(user.id,claimId).first());
      if(body.mode==='equip') {
        if(!owned)return json({...await snapshot(env,user.id),ok:false,error:'Сначала открой этот облик.'},409);
        await env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET active_skin=?,updated_at=? WHERE user_id=?').bind(skin.id,t,user.id).run();
        return json({ok:true,equipped:skin.id,...await snapshot(env,user.id)});
      }
      if(owned) {
        await env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET active_skin=?,updated_at=? WHERE user_id=?').bind(skin.id,t,user.id).run();
        return json({ok:true,equipped:skin.id,...await snapshot(env,user.id)});
      }
      if(skin.cost<=0)return json({ok:false,error:'Этот облик уже доступен.'},409);
      const ref='kr-game-skin:'+user.id+':'+skin.id;
      const burnDescription='Облик монеты KR TAP: '+skin.title;
      const results=await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at) SELECT ?,?,?,0,1,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=? AND NOT EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=?)").bind('skin:'+user.id+':'+skin.id,user.id,'skin:'+skin.id,t,user.id,skin.cost,'skin:'+user.id+':'+skin.id),
        env.DB.prepare("INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,-?,'burn',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=1 AND created_at=?) AND NOT EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)").bind(user.id,skin.cost,'СЖИГАНИЕ KR • '+burnDescription,ref,t,user.id,skin.cost,'skin:'+user.id+':'+skin.id,t,ref),
        env.DB.prepare("INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,?,'KR TAP',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)").bind(user.id,skin.cost,burnDescription,ref,t,ref),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET active_skin=?,burned_kr=burned_kr+?,updated_at=? WHERE user_id=? AND active_skin<>? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(skin.id,skin.cost,t,user.id,skin.id,ref)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes||!results?.[3]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Недостаточно KR или облик уже куплен.'},409);
      return json({ok:true,equipped:skin.id,spentKR:skin.cost,...await snapshot(env,user.id)});
    }
    if(action==='upgrade') {
      const type=String(body.upgrade||'');state=await loadState(env,user.id);
      let price=0,nextLevel=0,description='',updateSql='',args=[];
      if(type==='power'){const level=Math.max(0,Number(state.tap_power)-1);price=Math.max(1,Math.trunc(25*Math.pow(level+1,1.35)));nextLevel=level+1;description='сила тапа, уровень '+nextLevel;updateSql='UPDATE kv_kr_game_state_v2 SET tap_power=tap_power+1 WHERE user_id=? AND tap_power=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)';args=[user.id,Number(state.tap_power)];}
      else if(type==='energy'){const level=Math.max(0,Math.floor((Number(state.energy_max)-1000)/250));price=Math.max(1,Math.trunc(5*Math.pow(level+1,1.35)));nextLevel=level+1;description='запас энергии, уровень '+nextLevel;updateSql='UPDATE kv_kr_game_state_v2 SET energy_max=energy_max+250,energy=MIN(energy_max+250,energy+250) WHERE user_id=? AND energy_max=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)';args=[user.id,Number(state.energy_max)];}
      else if(type==='regen'){if(Number(state.regen_seconds)<=1)return json({...await snapshot(env,user.id),ok:false,error:'Скорость восстановления уже максимальная.'},409);const level=Math.max(0,2-Number(state.regen_seconds));price=Math.max(1,Math.trunc(8*Math.pow(level+1,1.35)));nextLevel=level+1;description='скорость восстановления, уровень '+nextLevel;updateSql='UPDATE kv_kr_game_state_v2 SET regen_seconds=MAX(1,regen_seconds-1) WHERE user_id=? AND regen_seconds=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)';args=[user.id,Number(state.regen_seconds)];}
      else if(type==='combo'){const profile=await env.DB.prepare('SELECT combo_bonus FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();const level=Math.max(0,Math.min(3,Number(profile?.combo_bonus||0)));if(level>=3)return json({...await snapshot(env,user.id),ok:false,error:'Комбо-усиление уже максимальное.'},409);price=Math.max(1,Math.trunc(15*Math.pow(level+1,1.65)));nextLevel=level+1;description='усиление комбо, уровень '+nextLevel;updateSql='UPDATE kv_kr_game_profile_v3 SET combo_bonus=combo_bonus+1,updated_at=? WHERE user_id=? AND combo_bonus=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)';args=[t,user.id,level];}
      else if(type==='storage'){const profile=await env.DB.prepare('SELECT hero_storage_hours FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();const hours=Math.max(8,Math.min(24,Number(profile?.hero_storage_hours||8)));if(hours>=24)return json({...await snapshot(env,user.id),ok:false,error:'Хранилище дохода уже максимальное.'},409);price=Math.max(1,Math.trunc(10*Math.pow((hours-8)/2+1,1.55)));nextLevel=(hours-8)/2+1;description='хранилище дохода героя, уровень '+nextLevel;updateSql='UPDATE kv_kr_game_profile_v3 SET hero_storage_hours=MIN(24,hero_storage_hours+2),updated_at=? WHERE user_id=? AND hero_storage_hours=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)';args=[t,user.id,hours];}
      else return json({ok:false,error:'Улучшение не найдено.'},400);
      const ref='kr-game-upgrade:'+user.id+':'+type+':'+nextLevel,burnDescription='Прокачка KR TAP: '+description;
      const updateStatement=type==='combo'||type==='storage'
        ? env.DB.prepare(updateSql).bind(...args,ref)
        : env.DB.prepare(updateSql).bind(...args,ref);
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,-?,'burn',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`).bind(user.id,price,'СЖИГАНИЕ KR • '+burnDescription,ref,t,user.id,price),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at) SELECT lower(hex(randomblob(16))),?,?,'KR TAP',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`).bind(user.id,price,burnDescription,ref,t,ref),
        updateStatement,
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET burned_kr=burned_kr+?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_burn_events WHERE reference_id=?)').bind(price,t,user.id,ref)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[2]?.meta?.changes)return json({...await snapshot(env,user.id),ok:false,error:'Недостаточно KR или улучшение уже обработано.'},409);
      return json({ok:true,spentKR:price,...await snapshot(env,user.id)});
    }
    return json({ok:false,error:'Неизвестное действие.'},400);
  } catch(e) { return json({ok:false,error:String(e?.message||'Ошибка KR TAP.')},500); }
}
