import { json, currentUser, readJson } from '../auth/_utils.js';
const OWNER='nikosip2000',MAX_SUPPLY=100000000000000;
async function requireOwner(request,env){
 if(!env.DB)return {error:json({ok:false,error:'База данных не подключена.'},503)};
 const user=await currentUser(request,env);
 if(!user)return {error:json({ok:false,error:'Необходима авторизация.'},401)};
 if(user.role!=='admin'||String(user.login).toLowerCase()!==OWNER)return {error:json({ok:false,error:'Недостаточно прав.'},403)};
 return {user};
}
async function ensureSupply(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_supply(id TEXT PRIMARY KEY CHECK(id='default'),max_supply INTEGER NOT NULL,issued_total INTEGER NOT NULL DEFAULT 0,burned_total INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL)`).run();
 const current=await env.DB.prepare('SELECT COALESCE(SUM(balance),0) AS total FROM (SELECT user_id,SUM(amount) AS balance FROM kv_kr_transactions GROUP BY user_id)').first();
 await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_supply(id,max_supply,issued_total,burned_total,updated_at) VALUES('default',?,?,0,unixepoch())").bind(MAX_SUPPLY,Math.max(0,Number(current?.total||0))).run();
 await env.DB.prepare("UPDATE kv_kr_supply SET max_supply=?,updated_at=unixepoch() WHERE id='default'").bind(MAX_SUPPLY).run();
}
export async function onRequestPost({request,env}){
 try{
  const auth=await requireOwner(request,env);if(auth.error)return auth.error;
  await ensureSupply(env);
  const body=await readJson(request),id=String(body.id||'').trim(),operation=String(body.operation||''),amount=Number(body.amount),note=String(body.note||'').trim().slice(0,120);
  if(!id)return json({ok:false,error:'Не выбран пользователь.'},400);
  if(!['add','subtract'].includes(operation))return json({ok:false,error:'Недопустимая операция.'},400);
  if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)return json({ok:false,error:'Количество KR должно быть целым числом от 1 до 1 000 000 000.'},400);
  const target=await env.DB.prepare('SELECT id FROM kv_users WHERE id=? LIMIT 1').bind(id).first();
  if(!target)return json({ok:false,error:'Пользователь не найден.'},404);
  const supply=await env.DB.prepare("SELECT max_supply,issued_total,burned_total FROM kv_kr_supply WHERE id='default'").first();
  const issued=Number(supply.issued_total),burned=Number(supply.burned_total),now=Math.floor(Date.now()/1000),txId=crypto.randomUUID(),ref=crypto.randomUUID();
  const signed=operation==='add'?amount:-amount,desc=(operation==='add'?'Начисление KR владельцем':'Списание KR владельцем')+(note?' · '+note:'');
  if(operation==='add'){
   if(issued+amount>Number(supply.max_supply))return json({ok:false,error:'Превышен лимит эмиссии 100 трлн KR.'},409);
   const next=issued+amount;
   const results=await env.DB.batch([
    env.DB.prepare("UPDATE kv_kr_supply SET issued_total=?,updated_at=? WHERE id='default' AND issued_total=?").bind(next,now,issued),
    env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT ?,?,?,'admin_credit',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_supply WHERE id='default' AND issued_total=?)`).bind(txId,id,signed,desc,ref,now,next)
   ]);
   if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({ok:false,error:'Эмиссия изменилась. Обнови страницу и повтори.'},409);
  }else{
   const balance=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(id).first();
   if(Number(balance?.balance||0)<amount)return json({ok:false,error:'Недостаточно KR на балансе для списания.'},409);
   const next=burned+amount;
   const results=await env.DB.batch([
    env.DB.prepare("UPDATE kv_kr_supply SET burned_total=?,updated_at=? WHERE id='default' AND burned_total=?").bind(next,now,burned),
    env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) SELECT ?,?,-?,'owner_burn',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_supply WHERE id='default' AND burned_total=?)`).bind(txId,id,amount,desc,ref,now,next)
   ]);
   if(!results?.[0]?.meta?.changes||!results?.[1]?.meta?.changes)return json({ok:false,error:'Эмиссия изменилась. Обнови страницу и повтори.'},409);
  }
  const row=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(id).first();
  return json({ok:true,userId:id,balance:Number(row?.balance||0),amount,operation});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось изменить баланс KR.')},500);}
}
