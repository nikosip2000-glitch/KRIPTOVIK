import { json, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';
export async function onRequestGet({request,env}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  const user=await currentUser(request,env);
  if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  await ensureKREconomy(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_kr_transactions_user ON kv_kr_transactions(user_id,created_at)').run();
  const balance=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(user.id).first();
  const rows=await env.DB.prepare('SELECT amount,operation,description,created_at AS createdAt FROM kv_kr_transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100').bind(user.id).all();
  return json({ok:true,balance:Math.trunc(Number(balance?.balance||0)),history:(rows.results||[]).map(row=>({...row,amount:Math.trunc(Number(row.amount)||0)})),rate:{usdt:1,kr:10},transfersEnabled:false});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить кошелёк KR.')},500);}
}
