import { json, currentUser, readJson } from '../auth/_utils.js';

const OWNER='nikosip2000';
const MAX_SUPPLY=100000000000000;

async function requireOwner(request,env){
  if(!env.DB)return {error:json({ok:false,error:'База данных не подключена.'},503)};
  const user=await currentUser(request,env);
  if(!user)return {error:json({ok:false,error:'Необходима авторизация.'},401)};
  if(user.role!=='admin'||String(user.login||'').toLowerCase()!==OWNER)
    return {error:json({ok:false,error:'Недостаточно прав.'},403)};
  return {user};
}
async function ensureSupply(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_supply(
    id TEXT PRIMARY KEY CHECK(id='default'),
    max_supply INTEGER NOT NULL,
    issued_total INTEGER NOT NULL DEFAULT 0,
    burned_total INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,
    description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_kr_transactions_user ON kv_kr_transactions(user_id,created_at)').run();
  const circulating=await env.DB.prepare('SELECT COALESCE(SUM(balance),0) AS total FROM (SELECT user_id,SUM(amount) AS balance FROM kv_kr_transactions GROUP BY user_id)').first();
  await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_supply(id,max_supply,issued_total,burned_total,updated_at) VALUES('default',?,?,0,unixepoch())")
    .bind(MAX_SUPPLY,Math.max(0,Number(circulating?.total||0))).run();
  await env.DB.prepare("UPDATE kv_kr_supply SET max_supply=?,updated_at=unixepoch() WHERE id='default'").bind(MAX_SUPPLY).run();
}
export async function onRequestGet({request,env}){
  try{
    const auth=await requireOwner(request,env);if(auth.error)return auth.error;
    await ensureSupply(env);
    const [supply,users,events]=await Promise.all([
      env.DB.prepare("SELECT max_supply AS maxSupply,issued_total AS issuedTotal,burned_total AS burnedTotal,updated_at AS updatedAt FROM kv_kr_supply WHERE id='default'").first(),
      env.DB.prepare(`SELECT u.id,u.login,COALESCE(u.full_name,u.display_name,u.login) AS name,
        COALESCE(SUM(t.amount),0) AS balance FROM kv_users u
        LEFT JOIN kv_kr_transactions t ON t.user_id=u.id
        GROUP BY u.id ORDER BY u.created_at DESC`).all(),
      env.DB.prepare(`SELECT t.amount,t.operation,t.description,t.created_at AS createdAt,u.login
        FROM kv_kr_transactions t JOIN kv_users u ON u.id=t.user_id
        WHERE t.operation IN ('owner_issue','owner_burn')
        ORDER BY t.created_at DESC LIMIT 100`).all()
    ]);
    return json({ok:true,supply,users:users.results||[],history:events.results||[]});
  }catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить управление KR.')},500);}
}
export async function onRequestPost({request,env}){
  try{
    const auth=await requireOwner(request,env);if(auth.error)return auth.error;
    await ensureSupply(env);
    const body=await readJson(request),action=String(body.action||''),userId=String(body.userId||'').trim();
    const amount=Number(body.amount),note=String(body.note||'').trim().slice(0,120);
    if(!['issue','burn'].includes(action))return json({ok:false,error:'Неизвестная операция.'},400);
    if(!userId)return json({ok:false,error:'Выбери пользователя.'},400);
    if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)
      return json({ok:false,error:'Количество KR должно быть целым числом от 1 до 1 000 000 000.'},400);
    const target=await env.DB.prepare('SELECT id,login FROM kv_users WHERE id=? LIMIT 1').bind(userId).first();
    if(!target)return json({ok:false,error:'Пользователь не найден.'},404);
    const supply=await env.DB.prepare("SELECT max_supply AS maxSupply,issued_total AS issuedTotal,burned_total AS burnedTotal FROM kv_kr_supply WHERE id='default'").first();
    const oldIssued=Number(supply.issuedTotal),oldBurned=Number(supply.burnedTotal),now=Math.floor(Date.now()/1000);
    const txId=crypto.randomUUID(),ref='owner-kr-'+action+':'+crypto.randomUUID();
    const signed=action==='issue'?amount:-amount;
    const description=(action==='issue'?'Ручная эмиссия KR владельцем':'Сжигание KR владельцем')+(note?' · '+note:'');
    if(action==='issue'){
      if(oldIssued+amount>Number(supply.maxSupply))return json({ok:false,error:'Превышен лимит эмиссии 100 трлн KR.'},409);
      const next=oldIssued+amount;
      const results=await env.DB.batch([
        env.DB.prepare("UPDATE kv_kr_supply SET issued_total=?,updated_at=? WHERE id='default' AND issued_total=?").bind(next,now,oldIssued),
        env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT ?,?,?,'owner_issue',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_supply WHERE id='default' AND issued_total=?)`)
          .bind(txId,userId,signed,description,ref,now,next)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({ok:false,error:'Данные эмиссии изменились. Обнови страницу и повтори.'},409);
    }else{
      const balance=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(userId).first();
      if(Number(balance?.balance||0)<amount)return json({ok:false,error:'На балансе пользователя недостаточно KR для сжигания.'},409);
      const next=oldBurned+amount;
      const results=await env.DB.batch([
        env.DB.prepare("UPDATE kv_kr_supply SET burned_total=?,updated_at=? WHERE id='default' AND burned_total=?").bind(next,now,oldBurned),
        env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT ?,?,-?,'owner_burn',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_supply WHERE id='default' AND burned_total=?)`)
          .bind(txId,userId,amount,description,ref,now,next)
      ]);
      if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({ok:false,error:'Данные эмиссии изменились. Обнови страницу и повтори.'},409);
    }
    const updated=await env.DB.prepare("SELECT max_supply AS maxSupply,issued_total AS issuedTotal,burned_total AS burnedTotal,updated_at AS updatedAt FROM kv_kr_supply WHERE id='default'").first();
    return json({ok:true,supply:updated,operation:action,amount});
  }catch(error){return json({ok:false,error:String(error?.message||'Не удалось выполнить операцию с KR.')},500);}
}
