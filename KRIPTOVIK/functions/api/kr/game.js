import { json, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';

const DAY_CAP = 50000;
const POINTS_PER_KR = 10000;
const DAILY_POINTS = 100;
const DAILY_QUESTS = [
  { id: 'daily-250', title: 'Разогрев', description: 'Сделай 250 нажатий за день', target: 250, reward: 150 },
  { id: 'daily-1000', title: 'На полной скорости', description: 'Сделай 1 000 нажатий за день', target: 1000, reward: 350 },
  { id: 'daily-3000', title: 'Король тапов', description: 'Сделай 3 000 нажатий за день', target: 3000, reward: 700 }
];
const BOOSTS = {
  x2: { multiplier: 2, seconds: 300, cost: 3, title: 'Турбо x2', description: 'Удваивает очки на 5 минут' },
  x3: { multiplier: 3, seconds: 120, cost: 4, title: 'Ультра x3', description: 'Утраивает очки на 2 минуты' }
};
const MISSIONS = [
  { id: 'tap-1000', title: 'Первый разгон', description: 'Набери 1 000 очков за всё время', target: 1000, reward: 1 },
  { id: 'tap-10000', title: 'На волне', description: 'Набери 10 000 очков за всё время', target: 10000, reward: 3 },
  { id: 'tap-50000', title: 'KR-легенда', description: 'Набери 50 000 очков за всё время', target: 50000, reward: 5 },
  { id: 'tap-100000', title: 'На орбите', description: 'Набери 100 000 очков за всё время', target: 100000, reward: 10 },
  { id: 'tap-250000', title: 'Золотой темп', description: 'Набери 250 000 очков за всё время', target: 250000, reward: 20 },
  { id: 'tap-500000', title: 'Повелитель KR', description: 'Набери 500 000 очков за всё время', target: 500000, reward: 35 },
  { id: 'tap-1000000', title: 'Легенда KR TAP', description: 'Набери 1 000 000 очков за всё время', target: 1000000, reward: 75 }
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
async function ensureTables(env) {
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
  const stateV2 = await tableColumns(db, 'kv_kr_game_state_v2');
  if (!stateV2?.has('day_taps')) await db.prepare('ALTER TABLE kv_kr_game_state_v2 ADD COLUMN day_taps INTEGER NOT NULL DEFAULT 0').run();
  if (!stateV2?.has('total_taps')) await db.prepare('ALTER TABLE kv_kr_game_state_v2 ADD COLUMN total_taps INTEGER NOT NULL DEFAULT 0').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_profile_v3(
    user_id TEXT PRIMARY KEY, streak_days INTEGER NOT NULL DEFAULT 0,
    last_daily_day TEXT NOT NULL DEFAULT '', boost_until INTEGER NOT NULL DEFAULT 0,
    boost_multiplier INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await db.prepare('INSERT OR IGNORE INTO kv_kr_game_profile_v3(user_id,updated_at) SELECT id,? FROM kv_users').bind(now()).run();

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
async function loadState(env, userId) {
  const t = now(), day = dayKey();
  await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_state_v2(user_id,day_key,energy_updated)
    VALUES(?,?,?)`).bind(userId, day, t).run();
  await env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET day_key=?,day_points=0,daily_kr_paid=0,day_taps=0
    WHERE user_id=? AND day_key<>?`).bind(day,userId,day).run();
  let s = await env.DB.prepare('SELECT * FROM kv_kr_game_state_v2 WHERE user_id=?').bind(userId).first();
  const elapsed = Math.max(0, t - Number(s.energy_updated || t));
  const energy = Math.min(Number(s.energy_max), Number(s.energy) + Math.floor(elapsed / Math.max(1,Number(s.regen_seconds))));
  const regenSeconds=Math.max(1,Number(s.regen_seconds)||2);
  const energyUpdated=Number(s.energy_updated||t)+Math.floor(elapsed/regenSeconds)*regenSeconds;
  if (energy !== Number(s.energy) || energyUpdated !== Number(s.energy_updated)) {
    await env.DB.prepare('UPDATE kv_kr_game_state_v2 SET energy=?,energy_updated=? WHERE user_id=?')
      .bind(energy,energyUpdated,userId).run();
    s = await env.DB.prepare('SELECT * FROM kv_kr_game_state_v2 WHERE user_id=?').bind(userId).first();
  }
  return s;
}
async function snapshot(env,userId) {
  const s=await loadState(env,userId);
  const bal=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(userId).first();
  const claims=await env.DB.prepare('SELECT claim_type FROM kv_kr_game_claims_v2 WHERE user_id=? AND processed=1').bind(userId).all();
  const claimed=new Set((claims.results||[]).map(x=>x.claim_type));
  const profile=await env.DB.prepare('SELECT * FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(userId).first();
  const t=now();
  const boostActive=Number(profile?.boost_until||0)>t;
  const points=Number(s.points_total);
  return {ok:true,state:{
    level:Math.floor(points/5000)+1,xp:points%5000,xpNext:5000,
    totalTaps:Number(s.total_taps||0),dayTaps:Number(s.day_taps||0),
    streakDays:Number(profile?.streak_days||0),
    boostUntil:boostActive?Number(profile.boost_until):0,
    boostMultiplier:boostActive?Number(profile.boost_multiplier||1):1,
    dailyQuests:DAILY_QUESTS.map(q=>({...q,done:claimed.has('dailyquest:'+s.day_key+':'+q.id),ready:Number(s.day_taps||0)>=q.target})),
    boosts:Object.entries(BOOSTS).map(([id,b])=>({id,...b,active:boostActive})),

    points:Number(s.points_total),today:Number(s.day_points),dailyCap:DAY_CAP,
    energy:Number(s.energy),energyMax:Number(s.energy_max),regenSeconds:Number(s.regen_seconds),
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
      const profile=await env.DB.prepare('SELECT boost_until,boost_multiplier FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      const multiplier=Number(profile?.boost_until||0)>t?Math.max(1,Math.min(3,Number(profile.boost_multiplier)||1)):1;
      const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
      if(!requestId)return json({ok:false,error:'Нет идентификатора нажатия.'},400);
      const claimId='tap:'+user.id+':'+requestId;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,'tap',0,0,?)`).bind(claimId,user.id,t),
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET energy=energy-?,energy_updated=?,
          points_total=points_total+CAST(MIN(?,MAX(0,?-day_points)) AS INTEGER),day_points=day_points+CAST(MIN(?,MAX(0,?-day_points)) AS INTEGER),day_taps=day_taps+?,total_taps=total_taps+?
          WHERE user_id=? AND energy>=? AND day_key=? AND EXISTS(
            SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)`)
          .bind(count,Number(state.energy_updated||t),count*Number(state.tap_power)*multiplier,DAY_CAP,count*Number(state.tap_power)*multiplier,DAY_CAP,count,count,user.id,count,day,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),user_id,CAST(day_points/? AS INTEGER) - daily_kr_paid,'reward',
          'Награда KR TAP за майнинг','kr-game-mining:'||user_id||':'||day_key||':'||CAST(day_points/? AS INTEGER),?
          FROM kv_kr_game_state_v2 WHERE user_id=? AND day_points>=? AND CAST(day_points/? AS INTEGER)>daily_kr_paid`)
          .bind(POINTS_PER_KR,POINTS_PER_KR,t,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET daily_kr_paid=CAST(day_points/? AS INTEGER)
          WHERE user_id=? AND daily_kr_paid<day_points/? AND EXISTS(
            SELECT 1 FROM kv_kr_transactions WHERE reference_id='kr-game-mining:'||kv_kr_game_state_v2.user_id||':'||kv_kr_game_state_v2.day_key||':'||(kv_kr_game_state_v2.day_points/?))`)
          .bind(POINTS_PER_KR,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[1]?.meta?.changes) {
        const exists=await env.DB.prepare('SELECT processed FROM kv_kr_game_claims_v2 WHERE claim_id=?').bind(claimId).first();
        if(exists?.processed===1)return json({ok:true,duplicate:true,...await snapshot(env,user.id)});
        return json({ok:false,error:'Недостаточно энергии. Подожди её восстановления.',...await snapshot(env,user.id)},409);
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
        env.DB.prepare(`UPDATE kv_kr_game_state_v2 SET points_total=points_total+?,day_points=day_points+MIN(?,MAX(0,?-day_points))
          WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)`)
          .bind(dailyReward,dailyReward,DAY_CAP,user.id,claimId),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET streak_days=?,last_daily_day=?,updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)')
          .bind(streak,day,t,user.id,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[0]?.meta?.changes || !results?.[1]?.meta?.changes)return json({ok:false,error:'Ежедневная награда уже получена.',...await snapshot(env,user.id)},409);
      return json({ok:true,dailyReward,...await snapshot(env,user.id)});
    }
    if(action==='dailyQuest') {
      const quest=DAILY_QUESTS.find(q=>q.id===String(body.questId||''));
      if(!quest)return json({ok:false,error:'Задание не найдено.'},400);
      state=await loadState(env,user.id);
      if(Number(state.day_taps||0)<quest.target)return json({ok:false,error:'Сначала выполни задание.',...await snapshot(env,user.id)},409);
      const claimId='dailyquest:'+user.id+':'+day+':'+quest.id;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims_v2(claim_id,user_id,claim_type,reward,processed,created_at) VALUES(?,?,?,?,0,?)`).bind(claimId,user.id,'dailyquest:'+day+':'+quest.id,quest.reward,t),
        env.DB.prepare('UPDATE kv_kr_game_state_v2 SET points_total=points_total+? WHERE user_id=? AND day_taps>=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims_v2 WHERE claim_id=? AND processed=0)').bind(quest.reward,user.id,quest.target,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims_v2 SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({ok:false,error:'Это задание уже получено.',...await snapshot(env,user.id)},409);
      return json({ok:true,questReward:quest.reward,...await snapshot(env,user.id)});
    }
    if(action==='boost') {
      const boost=BOOSTS[String(body.boostId||'')];
      const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
      if(!boost||!requestId)return json({ok:false,error:'Ускорение не найдено.'},400);
      const profile=await env.DB.prepare('SELECT boost_until FROM kv_kr_game_profile_v3 WHERE user_id=?').bind(user.id).first();
      if(Number(profile?.boost_until||0)>t)return json({ok:false,error:'Сначала дождись окончания текущего ускорения.',...await snapshot(env,user.id)},409);
      const ref='kr-game-boost:'+user.id+':'+requestId;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,-?,'purchase',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?
          AND COALESCE((SELECT boost_until FROM kv_kr_game_profile_v3 WHERE user_id=?),0)<=?`)
          .bind(user.id,boost.cost,'Ускорение KR TAP: '+boost.title,ref,t,user.id,boost.cost,user.id,t),
        env.DB.prepare('UPDATE kv_kr_game_profile_v3 SET boost_until=?,boost_multiplier=?,updated_at=? WHERE user_id=? AND boost_until<=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)')
          .bind(t+boost.seconds,boost.multiplier,t,user.id,t,ref)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({ok:false,error:'Недостаточно KR или ускорение уже активно.',...await snapshot(env,user.id)},409);
      return json({ok:true,boostStarted:true,...await snapshot(env,user.id)});
    }
    if(action==='mission') {
      const mission=MISSIONS.find(m=>m.id===String(body.missionId||''));
      if(!mission)return json({ok:false,error:'Задание не найдено.'},400);
      state=await loadState(env,user.id);
      if(Number(state.points_total)<mission.target)return json({ok:false,error:'Сначала выполни условие задания.',...await snapshot(env,user.id)},409);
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
      if(!results?.[0]?.meta?.changes)return json({ok:false,error:'Это задание уже получено.',...await snapshot(env,user.id)},409);
      return json({ok:true,missionReward:mission.reward,...await snapshot(env,user.id)});
    }
    if(action==='upgrade') {
      const type=String(body.upgrade||'');
      const options={
        power:{column:'tap_power',label:'Сила тапа',base:25,max:10},
        energy:{column:'energy_max',label:'Запас энергии',base:50,max:10},
        regen:{column:'regen_seconds',label:'Скорость восстановления',base:75,max:1}
      };
      const opt=options[type];if(!opt)return json({ok:false,error:'Улучшение не найдено.'},400);
      state=await loadState(env,user.id);
      const level=type==='power'?Number(state.tap_power)-1:type==='energy'?Math.round((Number(state.energy_max)-1000)/250):Math.round((2-Number(state.regen_seconds)));
      if(level>=opt.max)return json({ok:false,error:'Максимальный уровень достигнут.'},409);
      const price=Math.trunc(opt.base*(level+1));
      const ref='kr-game-upgrade:'+user.id+':'+type+':'+(level+1);
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,-?,'purchase',?,?,? WHERE
          (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`)
          .bind(user.id,price,'Прокачка KR TAP: '+opt.label,ref,t,user.id,price),
        type==='power'
          ? env.DB.prepare('UPDATE kv_kr_game_state_v2 SET tap_power=tap_power+1 WHERE user_id=? AND tap_power=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)').bind(user.id,Number(state.tap_power),ref)
          : type==='energy'
          ? env.DB.prepare('UPDATE kv_kr_game_state_v2 SET energy_max=energy_max+250,energy=MIN(energy+250,energy_max+250) WHERE user_id=? AND energy_max=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)').bind(user.id,Number(state.energy_max),ref)
          : env.DB.prepare('UPDATE kv_kr_game_state_v2 SET regen_seconds=MAX(1,regen_seconds-1) WHERE user_id=? AND regen_seconds=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)').bind(user.id,Number(state.regen_seconds),ref)
      ]);
      if(!results?.[0]?.meta?.changes)return json({ok:false,error:'Недостаточно KR или улучшение уже куплено.',...await snapshot(env,user.id)},409);
      return json({ok:true,spentKR:price,...await snapshot(env,user.id)});
    }
    return json({ok:false,error:'Неизвестное действие.'},400);
  } catch(e) { return json({ok:false,error:String(e?.message||'Ошибка KR TAP.')},500); }
}
