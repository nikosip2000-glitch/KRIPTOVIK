import { json, readJson, currentUser } from '../auth/_utils.js';

const OWNER = 'nikosip2000';
const CATALOG = {
  robot: [
    ['robot-multibot','MULTIBOT'],['robot-dxy','DXY'],['robot-gold-breakout','GOLD BREAKOUT'],
    ['robot-night-scalper-pro','NIGHT SCALPER PRO'],['robot-crypto-momentum-bot','CRYPTO MOMENTUM BOT'],
    ['robot-liquidity-reversal','LIQUIDITY REVERSAL'],['robot-tuda-syuda-auto-ea','TUDA-SYUDA AUTO EA'],
    ['robot-swing-trend-hunter','SWING TREND HUNTER'],['robot-smart-prop-helper','SMART PROP HELPER']
  ],
  indicator: [
    ['indicator-momentum-master','MOMENTUM MASTER'],
    ['indicator-kr-wavebeast','WAVE BEAST'],
    ['indicator-kr-pulseriot','PULSE RIOT'],
    ['indicator-kr-trendreaper','TREND REAPER'],
    ['indicator-kr-shadowflow','SHADOW FLOW'],
    ['indicator-kr-liquidityghost','LIQUIDITY GHOST'],
    ['indicator-kr-voltrage','VOLT RAGE'],
    ['indicator-kr-reversalchaos','REVERSAL CHAOS'],
    ['indicator-kr-breakoutbeast','BREAKOUT BEAST'],
    ['indicator-kr-marketpredator','MARKET PREDATOR']
  ],
  tariff: [
    ['tariff-spk','СПК — СЧЕТ ПОД КОНТРОЛЕМ'],['tariff-nkp','НКП — НАБОР КРИПТОПОРТФЕЛЯ'],
    ['tariff-trading-signals','ТС — ТОРГОВЫЕ СИГНАЛЫ'],['tariff-vip-mentorship','VIP МЕНТОРСТВО KRIPTOVIK'],
    ['tariff-indicator-pro','ПАКЕТ «ИНДИКАТОР PRO»'],['tariff-algo-maximum','ПАКЕТ «АЛГО-МАКСИМУМ»']
  ]
};

async function ensureTables(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    item_type TEXT NOT NULL CHECK(item_type IN ('course','indicator','robot','tariff')),
    item_id TEXT NOT NULL,
    item_title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
    granted_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_access_user_status ON kv_access_grants(user_id,status)').run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_course_access (
    user_id TEXT NOT NULL, course_id TEXT NOT NULL, course_title TEXT NOT NULL,
    access_type TEXT NOT NULL DEFAULT 'self-study', created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id,course_id), FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
}
async function ownerAuth(request, env) {
  if (!env.DB) return { response: json({ok:false,error:'База данных не подключена.'},503) };
  const user = await currentUser(request, env);
  if (!user) return { response: json({ok:false,error:'Необходима авторизация.'},401) };
  if (user.role !== 'admin' || String(user.login||'').toLowerCase() !== OWNER) return { response: json({ok:false,error:'Выдавать доступ может только владелец KRIPTOVIK.'},403) };
  return { user };
}
function catalog() {
  return Object.entries(CATALOG).flatMap(([type, items]) => items.map(([id,title]) => ({type,id,title})));
}
function makeId() {
  return crypto.randomUUID();
}
async function listGrants(env,userId) {
  const r=await env.DB.prepare(`SELECT id,item_type,item_id,item_title,status,created_at,updated_at
    FROM kv_access_grants WHERE user_id=? ORDER BY created_at DESC`).bind(userId).all();
  return (r.results||[]).map(x=>({id:x.id,itemType:x.item_type,itemId:x.item_id,title:x.item_title,status:x.status,grantedAt:x.created_at,updatedAt:x.updated_at}));
}
export async function onRequestGet({request,env}) {
  try {
    const auth=await ownerAuth(request,env); if(auth.response)return auth.response;
    await ensureTables(env);
    const userId=new URL(request.url).searchParams.get('userId');
    if(!userId)return json({ok:true,catalog:catalog()});
    const target=await env.DB.prepare("SELECT id,login,account_type FROM kv_users WHERE id=? LIMIT 1").bind(userId).first();
    if(!target||target.account_type!=='client')return json({ok:false,error:'Клиент не найден.'},404);
    return json({ok:true,grants:await listGrants(env,userId),catalog:catalog()});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось загрузить доступы.')},500); }
}
export async function onRequestPost({request,env}) {
  try {
    const auth=await ownerAuth(request,env); if(auth.response)return auth.response;
    const body=await readJson(request);
    const userId=String(body.userId||'').trim(), type=String(body.itemType||''), id=String(body.itemId||'').trim();
    if(!userId||!['course','indicator','robot','tariff'].includes(type)||!id)return json({ok:false,error:'Заполните данные доступа.'},400);
    const target=await env.DB.prepare("SELECT id,account_type FROM kv_users WHERE id=? LIMIT 1").bind(userId).first();
    if(!target||target.account_type!=='client')return json({ok:false,error:'Клиент не найден.'},404);
    let title='';
    if(type==='course') {
      if(id==='intro-trading'||!/^[a-z0-9][a-z0-9-]{1,79}$/.test(id))return json({ok:false,error:'Вводное обучение выдаётся отдельно. Укажите ID другого курса.'},400);
      title=String(body.title||'').trim().slice(0,120);
      if(!title)return json({ok:false,error:'Укажите название курса.'},400);
    } else {
      const item=(CATALOG[type]||[]).find(x=>x[0]===id);
      if(!item)return json({ok:false,error:'Такого товара нет в каталоге.'},400);
      title=item[1];
    }
    await ensureTables(env);
    const now=Math.floor(Date.now()/1000);
    const existing=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active' LIMIT 1").bind(userId,type,id).first();
    if(existing)return json({ok:false,error:'У клиента уже есть активный доступ к этому продукту.'},409);
    const grantId=makeId();
    await env.DB.prepare(`INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at)
      VALUES(?,?,?,?,?,'active',?,?,?)`).bind(grantId,userId,type,id,title,auth.user.id,now,now).run();
    if(type==='course') {
      const existingCourse=await env.DB.prepare('SELECT access_type FROM kv_course_access WHERE user_id=? AND course_id=? LIMIT 1').bind(userId,id).first();
      if(existingCourse) {
        await env.DB.prepare("UPDATE kv_access_grants SET status='revoked',updated_at=? WHERE id=?").bind(now,grantId).run();
        return json({ok:false,error:'У клиента уже есть доступ к этому курсу.'},409);
      }
      await env.DB.prepare('INSERT INTO kv_course_access(user_id,course_id,course_title,access_type,created_at) VALUES(?,?,?,?,?)')
        .bind(userId,id,title,'manual',now).run();
    }
    return json({ok:true,grant:{id:grantId,itemType:type,itemId:id,title,status:'active',grantedAt:now}},201);
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось выдать доступ.')},500); }
}
export async function onRequestDelete({request,env}) {
  try {
    const auth=await ownerAuth(request,env); if(auth.response)return auth.response;
    const body=await readJson(request), grantId=String(body.id||'').trim();
    if(!grantId)return json({ok:false,error:'Не указан доступ.'},400);
    await ensureTables(env);
    const grant=await env.DB.prepare("SELECT id,user_id,item_type,item_id FROM kv_access_grants WHERE id=? AND status='active' LIMIT 1").bind(grantId).first();
    if(!grant)return json({ok:false,error:'Активный доступ не найден.'},404);
    const now=Math.floor(Date.now()/1000);
    await env.DB.prepare("UPDATE kv_access_grants SET status='revoked',updated_at=? WHERE id=?").bind(now,grantId).run();
    if(grant.item_type==='course') {
      await env.DB.prepare("DELETE FROM kv_course_access WHERE user_id=? AND course_id=? AND access_type='manual'").bind(grant.user_id,grant.item_id).run();
    }
    return json({ok:true,revokedId:grantId});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось отозвать доступ.')},500); }
}
