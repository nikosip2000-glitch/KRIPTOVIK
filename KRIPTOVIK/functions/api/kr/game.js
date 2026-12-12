import { json, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';

const DAY_CAP = 50000;
const POINTS_PER_KR = 10000;
const DAILY_POINTS = 100;
const MISSIONS = [
  { id: 'tap-1000', title: 'Первый разгон', description: 'Набери 1 000 очков за всё время', target: 1000, reward: 1 },
  { id: 'tap-10000', title: 'На волне', description: 'Набери 10 000 очков за всё время', target: 10000, reward: 3 },
  { id: 'tap-50000', title: 'KR-легенда', description: 'Набери 50 000 очков за всё время', target: 50000, reward: 5 }
];
const now = () => Math.floor(Date.now() / 1000);
const dayKey = () => new Date().toISOString().slice(0, 10);

async function ensureColumn(db, table, column, definition) {
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  const columns = new Set((info.results || []).map(row => row.name));
  if (!columns.has(column)) {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  }
}
async function ensureTables(env) {
  await ensureKREconomy(env);
  const db = env.DB;
  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_state(
    user_id TEXT PRIMARY KEY, points_total INTEGER NOT NULL DEFAULT 0,
    day_key TEXT NOT NULL DEFAULT '', day_points INTEGER NOT NULL DEFAULT 0,
    daily_kr_paid INTEGER NOT NULL DEFAULT 0, energy INTEGER NOT NULL DEFAULT 1000,
    energy_updated INTEGER NOT NULL DEFAULT 0, tap_power INTEGER NOT NULL DEFAULT 1,
    energy_max INTEGER NOT NULL DEFAULT 1000, regen_seconds INTEGER NOT NULL DEFAULT 2,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  // CREATE TABLE IF NOT EXISTS does not migrate tables created by earlier game versions.
  // Add missing fields in place so existing player progress is retained.
  const stateColumns = [
    ['points_total', 'INTEGER NOT NULL DEFAULT 0'],
    ['day_key', "TEXT NOT NULL DEFAULT ''"],
    ['day_points', 'INTEGER NOT NULL DEFAULT 0'],
    ['daily_kr_paid', 'INTEGER NOT NULL DEFAULT 0'],
    ['energy', 'INTEGER NOT NULL DEFAULT 1000'],
    ['energy_updated', 'INTEGER NOT NULL DEFAULT 0'],
    ['tap_power', 'INTEGER NOT NULL DEFAULT 1'],
    ['energy_max', 'INTEGER NOT NULL DEFAULT 1000'],
    ['regen_seconds', 'INTEGER NOT NULL DEFAULT 2']
  ];
  for (const [column, definition] of stateColumns) {
    await ensureColumn(db, 'kv_kr_game_state', column, definition);
  }
  await db.prepare(`UPDATE kv_kr_game_state SET day_key=? WHERE day_key IS NULL OR day_key=''`)
    .bind(dayKey()).run();
  await db.prepare(`UPDATE kv_kr_game_state SET energy_updated=? WHERE energy_updated IS NULL OR energy_updated=0`)
    .bind(now()).run();

  await db.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_claims(
    claim_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, claim_type TEXT NOT NULL DEFAULT '',
    reward INTEGER NOT NULL DEFAULT 0, processed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT 0, FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  const claimColumns = [
    ['user_id', "TEXT NOT NULL DEFAULT ''"],
    ['claim_type', "TEXT NOT NULL DEFAULT ''"],
    ['reward', 'INTEGER NOT NULL DEFAULT 0'],
    ['processed', 'INTEGER NOT NULL DEFAULT 0'],
    ['created_at', 'INTEGER NOT NULL DEFAULT 0']
  ];
  for (const [column, definition] of claimColumns) {
    await ensureColumn(db, 'kv_kr_game_claims', column, definition);
  }
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_kr_game_claims_user ON kv_kr_game_claims(user_id,created_at)').run();
  await db.prepare(`INSERT OR IGNORE INTO kv_kr_game_state(user_id,day_key,energy_updated)
    SELECT id,?,? FROM kv_users`).bind(dayKey(), now()).run();
}
async function loadState(env, userId) {
  const t = now(), day = dayKey();
  await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_state(user_id,day_key,energy_updated)
    VALUES(?,?,?)`).bind(userId, day, t).run();
  await env.DB.prepare(`UPDATE kv_kr_game_state SET day_key=?,day_points=0,daily_kr_paid=0
    WHERE user_id=? AND day_key<>?`).bind(day,userId,day).run();
  let s = await env.DB.prepare('SELECT * FROM kv_kr_game_state WHERE user_id=?').bind(userId).first();
  const elapsed = Math.max(0, t - Number(s.energy_updated || t));
  const energy = Math.min(Number(s.energy_max), Number(s.energy) + Math.floor(elapsed / Math.max(1,Number(s.regen_seconds))));
  if (energy !== Number(s.energy) || t - Number(s.energy_updated) >= Number(s.regen_seconds)) {
    await env.DB.prepare('UPDATE kv_kr_game_state SET energy=?,energy_updated=? WHERE user_id=?')
      .bind(energy,t,userId).run();
    s = await env.DB.prepare('SELECT * FROM kv_kr_game_state WHERE user_id=?').bind(userId).first();
  }
  return s;
}
async function snapshot(env,userId) {
  const s=await loadState(env,userId);
  const bal=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(userId).first();
  const claims=await env.DB.prepare('SELECT claim_type FROM kv_kr_game_claims WHERE user_id=? AND processed=1').bind(userId).all();
  const claimed=new Set((claims.results||[]).map(x=>x.claim_type));
  const t=now();
  return {ok:true,state:{
    points:Number(s.points_total),today:Number(s.day_points),dailyCap:DAY_CAP,
    energy:Number(s.energy),energyMax:Number(s.energy_max),regenSeconds:Number(s.regen_seconds),
    tapPower:Number(s.tap_power),dailyClaimed:claimed.has('daily:'+s.day_key),
    missions:MISSIONS.map(m=>({...m,done:claimed.has('mission:'+m.id),ready:Number(s.points_total)>=m.target}))
  },balance:Number(bal?.balance||0),serverTime:t};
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
      const count=Math.max(1,Math.min(50,Math.floor(Number(body.count)||1)));
      const requestId=String(body.requestId||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,80);
      if(!requestId)return json({ok:false,error:'Нет идентификатора нажатия.'},400);
      const claimId='tap:'+user.id+':'+requestId;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,'tap',0,0,?)`).bind(claimId,user.id,t),
        env.DB.prepare(`UPDATE kv_kr_game_state SET energy=energy-?,energy_updated=?,
          points_total=points_total+MIN(?,MAX(0,?-day_points)),day_points=day_points+MIN(?,MAX(0,?-day_points))
          WHERE user_id=? AND energy>=? AND day_key=? AND EXISTS(
            SELECT 1 FROM kv_kr_game_claims WHERE claim_id=? AND processed=0)`)
          .bind(count,t,count*Number(state.tap_power),DAY_CAP,count*Number(state.tap_power),DAY_CAP,user.id,count,day,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),user_id,(day_points/?) - daily_kr_paid,'reward',
          'Награда KR TAP за майнинг','kr-game-mining:'||user_id||':'||day_key||':'||(day_points/?),?
          FROM kv_kr_game_state WHERE user_id=? AND day_points>=? AND (day_points/? )>daily_kr_paid`)
          .bind(POINTS_PER_KR,POINTS_PER_KR,t,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare(`UPDATE kv_kr_game_state SET daily_kr_paid=day_points/?
          WHERE user_id=? AND daily_kr_paid<day_points/? AND EXISTS(
            SELECT 1 FROM kv_kr_transactions WHERE reference_id='kr-game-mining:'||kv_kr_game_state.user_id||':'||kv_kr_game_state.day_key||':'||(kv_kr_game_state.day_points/?))`)
          .bind(POINTS_PER_KR,user.id,POINTS_PER_KR,POINTS_PER_KR),
        env.DB.prepare('UPDATE kv_kr_game_claims SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[1]?.meta?.changes) {
        const exists=await env.DB.prepare('SELECT processed FROM kv_kr_game_claims WHERE claim_id=?').bind(claimId).first();
        if(exists?.processed===1)return json({ok:true,duplicate:true,...await snapshot(env,user.id)});
        return json({ok:false,error:'Недостаточно энергии. Подожди её восстановления.',...await snapshot(env,user.id)},409);
      }
      return json({ok:true,...await snapshot(env,user.id)});
    }
    if(action==='daily') {
      const claimId='daily:'+user.id+':'+day;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,?,0,0,?)`).bind(claimId,user.id,'daily:'+day,t),
        env.DB.prepare(`UPDATE kv_kr_game_state SET points_total=points_total+?,day_points=day_points+MIN(?,MAX(0,?-day_points))
          WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_claims WHERE claim_id=? AND processed=0)`)
          .bind(DAILY_POINTS,DAILY_POINTS,DAY_CAP,user.id,claimId),
        env.DB.prepare('UPDATE kv_kr_game_claims SET processed=1 WHERE claim_id=? AND processed=0').bind(claimId)
      ]);
      if(!results?.[0]?.meta?.changes || !results?.[1]?.meta?.changes)return json({ok:false,error:'Ежедневная награда уже получена.',...await snapshot(env,user.id)},409);
      return json({ok:true,dailyReward:DAILY_POINTS,...await snapshot(env,user.id)});
    }
    if(action==='mission') {
      const mission=MISSIONS.find(m=>m.id===String(body.missionId||''));
      if(!mission)return json({ok:false,error:'Задание не найдено.'},400);
      state=await loadState(env,user.id);
      if(Number(state.points_total)<mission.target)return json({ok:false,error:'Сначала выполни условие задания.',...await snapshot(env,user.id)},409);
      const claimId='mission:'+user.id+':'+mission.id;
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims(claim_id,user_id,claim_type,reward,processed,created_at)
          VALUES(?,?,?,?,1,?)`).bind(claimId,user.id,'mission:'+mission.id,mission.reward,t),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,?, 'reward',?,?,? WHERE EXISTS(
            SELECT 1 FROM kv_kr_game_claims WHERE claim_id=? AND processed=1 AND created_at=?)
          AND (SELECT points_total FROM kv_kr_game_state WHERE user_id=?)>=?`)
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
      const price=opt.base*(level+1);
      const ref='kr-game-upgrade:'+user.id+':'+type+':'+(level+1);
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT lower(hex(randomblob(16))),?,-?,'purchase',?,?,? WHERE
          (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`)
          .bind(user.id,price,'Прокачка KR TAP: '+opt.label,ref,t,user.id,price),
        type==='power'
          ? env.DB.prepare('UPDATE kv_kr_game_state SET tap_power=tap_power+1 WHERE user_id=? AND tap_power=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)').bind(user.id,Number(state.tap_power),ref)
          : type==='energy'
          ? env.DB.prepare('UPDATE kv_kr_game_state SET energy_max=energy_max+250,energy=MIN(energy+250,energy_max+250) WHERE user_id=? AND energy_max=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)').bind(user.id,Number(state.energy_max),ref)
          : env.DB.prepare('UPDATE kv_kr_game_state SET regen_seconds=MAX(1,regen_seconds-1) WHERE user_id=? AND regen_seconds=? AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)').bind(user.id,Number(state.regen_seconds),ref)
      ]);
      if(!results?.[0]?.meta?.changes)return json({ok:false,error:'Недостаточно KR или улучшение уже куплено.',...await snapshot(env,user.id)},409);
      return json({ok:true,spentKR:price,...await snapshot(env,user.id)});
    }
    return json({ok:false,error:'Неизвестное действие.'},400);
  } catch(e) { return json({ok:false,error:String(e?.message||'Ошибка KR TAP.')},500); }
}
