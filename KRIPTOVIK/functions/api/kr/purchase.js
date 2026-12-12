import { json, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';
const CATALOG={
'walt-wallet':{type:'course',title:'WALT — КРИПТОПОРТФЕЛЬ И ВОЗМОЖНОСТИ КОШЕЛЬКА',usd:100},
'crypto-market':{type:'course',title:'КАК РАБОТАЕТ КРИПТОРЫНОК',usd:100},
'crypto-wallets':{type:'course',title:'КОШЕЛЬКИ И БЕЗОПАСНОСТЬ',usd:40},
'forex-basics':{type:'course',title:'ФОРЕКС С НУЛЯ',usd:100},
'forex-mt5':{type:'course',title:'ФОРЕКС В MT5',usd:100},
'gold-basics':{type:'course',title:'ЗОЛОТО: ОСНОВЫ ТОРГОВЛИ',usd:245},
'gold-tuda-suda':{type:'course',title:'ТУДА-СЮДА',usd:500},
'algo-mt5':{type:'course',title:'СОВЕТНИКИ В MT5',usd:25},
'algo-strategies':{type:'course',title:'СТРАТЕГИИ И НАСТРОЙКИ РОБОТОВ',usd:75},
'algo-testing':{type:'course',title:'ТЕСТИРОВАНИЕ РОБОТОВ В MT5',usd:50},
'algo-multibot':{type:'course',title:'MULTIBOT — ФЛАГМАН KRIPTOVIK',usd:1000},
'indicator-momentum-master':{type:'indicator',title:'MOMENTUM MASTER',usd:65},
'indicator-kr-wavebeast':{type:'indicator',title:'WAVE BEAST',usd:42},
'indicator-kr-pulseriot':{type:'indicator',title:'PULSE RIOT',usd:74},
'indicator-kr-trendreaper':{type:'indicator',title:'TREND REAPER',usd:51},
'indicator-kr-shadowflow':{type:'indicator',title:'SHADOW FLOW',usd:38},
'indicator-kr-liquidityghost':{type:'indicator',title:'LIQUIDITY GHOST',usd:68},
'indicator-kr-voltrage':{type:'indicator',title:'VOLT RAGE',usd:25},
'indicator-kr-reversalchaos':{type:'indicator',title:'REVERSAL CHAOS',usd:33},
'indicator-kr-breakoutbeast':{type:'indicator',title:'BREAKOUT BEAST',usd:49},
'indicator-kr-marketpredator':{type:'indicator',title:'MARKET PREDATOR',usd:47},
'robot-multibot':{type:'robot',title:'MULTIBOT',usd:1000},
'robot-dxy':{type:'robot',title:'DXY',usd:700},
'robot-gold-breakout':{type:'robot',title:'GOLD BREAKOUT',usd:500},
'robot-night-scalper-pro':{type:'robot',title:'NIGHT SCALPER PRO',usd:450},
'robot-crypto-momentum-bot':{type:'robot',title:'CRYPTO MOMENTUM BOT',usd:650},
'robot-liquidity-reversal':{type:'robot',title:'LIQUIDITY REVERSAL',usd:550},
'robot-tuda-syuda-auto-ea':{type:'robot',title:'TUDA-SYUDA AUTO EA',usd:850},
'robot-swing-trend-hunter':{type:'robot',title:'SWING TREND HUNTER',usd:480},
'robot-smart-prop-helper':{type:'robot',title:'SMART PROP HELPER',usd:320}
};
async function ensureTables(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_course_access(user_id TEXT NOT NULL,course_id TEXT NOT NULL,course_title TEXT NOT NULL,access_type TEXT NOT NULL DEFAULT 'self-study',created_at INTEGER NOT NULL,PRIMARY KEY(user_id,course_id),FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
}
export async function onRequestPost({request,env}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  const body=await request.json().catch(()=>({})),productId=String(body.productId||'').trim(),product=CATALOG[productId];
  if(!product)return json({ok:false,error:'Неизвестный товар.'},400);
  const krAmount=Math.round(product.usd*10);
  if(!Number.isSafeInteger(krAmount)||krAmount<1)return json({ok:false,error:'Некорректная стоимость товара.'},400);
  await ensureTables(env);
  await ensureKREconomy(env);
  const owned=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active' LIMIT 1").bind(user.id,product.type,productId).first();
  if(owned)return json({ok:false,alreadyOwned:true,error:'Этот товар уже есть в твоих покупках.'},409);
  const now=Math.floor(Date.now()/1000),purchaseId=crypto.randomUUID(),txId=crypto.randomUUID(),ref='kr-purchase:'+purchaseId;
  const debit=env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
   SELECT ?,?,-?,'purchase',?,?,? WHERE
   (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?
   AND NOT EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active')`)
   .bind(txId,user.id,krAmount,'Покупка '+product.title+' за KR',ref,now,user.id,krAmount,user.id,product.type,productId);
  const grant=env.DB.prepare(`INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at)
   SELECT ?,?,?,?,?,'active','kr',?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)
   AND NOT EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active')`)
   .bind(crypto.randomUUID(),user.id,product.type,productId,product.title,now,now,ref,user.id,product.type,productId);
  const purchaseReward=Math.round(product.usd); // 10% of purchase value in KR
  const burnKR=Math.max(1,Math.round(krAmount*0.01));
  const treasuryKR=krAmount-burnKR;
  const burn=env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_burn_events(id,user_id,amount,source,description,reference_id,created_at)
   SELECT ?,?,?,'purchase',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?) AND EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active')`)
   .bind(crypto.randomUUID(),user.id,burnKR,'Сжигание 1% при покупке: '+product.title,'kr-purchase-burn:'+purchaseId,now,ref,user.id,product.type,productId);
  const treasury=env.DB.prepare(`INSERT INTO kv_kr_treasury(id,balance,updated_at)
   SELECT 'default',?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?) AND EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active')
   ON CONFLICT(id) DO UPDATE SET balance=kv_kr_treasury.balance+excluded.balance,updated_at=excluded.updated_at`)
   .bind(treasuryKR,now,ref,user.id,product.type,productId);
  const reward=env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
   SELECT ?,?,?, 'reward',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?) AND EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active')`)
   .bind(crypto.randomUUID(),user.id,purchaseReward,'Бонус 10% за покупку: '+product.title,'purchase-reward:'+purchaseId,now,ref,user.id,product.type,productId);
  const statements=[debit,grant,burn,treasury,reward];
  if(product.type==='course'){
   statements.push(env.DB.prepare(`INSERT OR IGNORE INTO kv_course_access(user_id,course_id,course_title,access_type,created_at)
    SELECT ?,?,?,'purchased',? WHERE EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type='course' AND item_id=? AND status='active')`).bind(user.id,productId,product.title,now,user.id,productId));
  }
  if(productId==='algo-multibot'){
   statements.push(env.DB.prepare(`INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at)
    SELECT ?,?,'robot','robot-multibot','MULTIBOT','active','kr',?,? WHERE EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type='course' AND item_id='algo-multibot' AND status='active')
    AND NOT EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type='robot' AND item_id='robot-multibot' AND status='active')`).bind(crypto.randomUUID(),user.id,now,now,user.id,user.id));
  }
  const results=await env.DB.batch(statements);
  if(!results?.[0]?.meta?.changes)return json({ok:false,error:'Недостаточно KR на балансе или товар уже куплен.',insufficientBalance:true},409);
  const balance=await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(user.id).first();
  const rewardKR=results?.[4]?.meta?.changes?purchaseReward:0;
  return json({ok:true,purchased:true,productId,title:product.title,spentKR:krAmount,burnedKR:burnKR,treasuryKR,rewardKR,usdPrice:product.usd,discountPercent:0,balance:Number(balance?.balance||0)});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось купить товар за KR.')},500);}
}
