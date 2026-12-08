import { json, currentUser, readJson } from '../auth/_utils.js';
const OWNER='nikosip2000';
async function requireOwner(request,env){
 if(!env.DB)return {error:json({ok:false,error:'База данных не подключена.'},503)};
 const user=await currentUser(request,env);
 if(!user)return {error:json({ok:false,error:'Необходима авторизация.'},401)};
 if(user.role!=='admin'||String(user.login).toLowerCase()!==OWNER)return {error:json({ok:false,error:'Недостаточно прав.'},403)};
 return {user};
}
export async function onRequestPost({request,env}){
 try{
  const auth=await requireOwner(request,env);if(auth.error)return auth.error;
  const body=await readJson(request),id=String(body.id||'').trim(),operation=String(body.operation||''),amount=Number(body.amount),note=String(body.note||'').trim().slice(0,120);
  if(!id)return json({ok:false,error:'Не выбран пользователь.'},400);
  if(!['add','subtract'].includes(operation))return json({ok:false,error:'Недопустимая операция.'},400);
  if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000)return json({ok:false,error:'Количество KR должно быть целым числом от 1 до 1 000 000 000.'},400);
  const target=await env.DB.prepare('SELECT id FROM kv_users WHERE id=? LIMIT 1').bind(id).first();
  if(!target)return json({ok:false,error:'Пользователь не найден.'},404);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_kr_transactions_user ON kv_kr_transactions(user_id,created_at)').run();
  const now=Math.floor(Date.now()/1000),txId=crypto.randomUUID(),ref=crypto.randomUUID(),signed=operation==='add'?amount:-amount;
  const description=(operation==='add'?'Начисление KR владельцем':'Списание KR владельцем')+(note?' · '+note:'');
  const result=await env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
   SELECT ?,?,?,?,?,?,? WHERE ?=1 OR (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`)
   .bind(txId,id,signed,operation==='add'?'admin_credit':'admin_debit',description,ref,now,operation==='add'?1:0,id,amount).run();
  if(!result.meta?.changes)return json({ok:false,error:'Недостаточно KR на балансе для списания.'},409);
  const row=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(id).first();
  return json({ok:true,userId:id,balance:Number(row?.balance||0),amount,operation});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось изменить баланс KR.')},500);}
}
