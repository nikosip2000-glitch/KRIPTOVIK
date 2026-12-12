import { json } from '../../auth/_utils.js';
import { ensureKREconomy } from '../../kr/_supply.js';
function toHex(bytes){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
function safeEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function validSignature(token,raw,signature){
 const tokenHash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const key=await crypto.subtle.importKey('raw',tokenHash,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw));
 return safeEqual(toHex(mac),String(signature||'').toLowerCase());
}
async function ensureTables(env){
 await ensureKREconomy(env);
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_kr_transactions_user ON kv_kr_transactions(user_id,created_at)').run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_course_access(user_id TEXT NOT NULL,course_id TEXT NOT NULL,course_title TEXT NOT NULL,access_type TEXT NOT NULL DEFAULT 'self-study',created_at INTEGER NOT NULL,PRIMARY KEY(user_id,course_id),FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
}
export async function onRequestPost({request,env,params}){
 try{
  if(!env.DB||!env.CRYPTOPAY_API_TOKEN)return json({ok:false,error:'Payment service is not configured.'},503);
  const secret=String(env.CRYPTOPAY_WEBHOOK_PATH||'');
  if(!secret||!params?.secret||!safeEqual(String(params.secret),secret))return json({ok:false},404);
  const raw=await request.text(),signature=request.headers.get('crypto-pay-api-signature')||'';
  if(!await validSignature(env.CRYPTOPAY_API_TOKEN,raw,signature))return json({ok:false,error:'Invalid signature.'},401);
  const update=JSON.parse(raw);if(update.update_type!=='invoice_paid')return json({ok:true,ignored:true});
  const invoice=update.payload||{},invoiceId=String(invoice.invoice_id||'');
  if(!invoiceId||invoice.status!=='paid')return json({ok:false,error:'Invalid invoice payload.'},400);
  await ensureTables(env);
  const order=await env.DB.prepare('SELECT * FROM kv_payment_orders WHERE invoice_id=? LIMIT 1').bind(invoiceId).first();
  if(!order)return json({ok:true,ignored:true});
  let payload={};try{payload=JSON.parse(invoice.payload||'{}')}catch{}
  if(payload.order_id!==order.id||payload.user_id!==order.user_id||payload.product_id!==order.item_id)return json({ok:false,error:'Invoice payload mismatch.'},400);
  const assets=['USDT','TON','BTC','ETH','LTC','BNB','TRX','USDC'];
  if(invoice.currency_type!=='fiat'||invoice.fiat!=='USD'||Number(invoice.amount)!==Number(order.amount)||!assets.includes(String(invoice.paid_asset||'').toUpperCase()))return json({ok:false,error:'Invoice amount or asset mismatch.'},400);
  const now=Math.floor(Date.now()/1000);
  await env.DB.prepare("UPDATE kv_payment_orders SET status='paid',paid_at=COALESCE(paid_at,?),updated_at=? WHERE invoice_id=? AND status IN ('creating','pending','paid')").bind(now,now,invoiceId).run();
  if(order.item_type==='kr_topup'){
   const packageMatch=order.item_id.match(/^kr-topup-(100|250|500|1000|2500)$/);
   const customMatch=order.item_id.match(/^kr-custom-([1-9][0-9]{0,4})$/);
   const credit=Number((packageMatch||customMatch||[])[1]);
   if(!Number.isSafeInteger(credit)||credit<1||credit>30000)return json({ok:false,error:'Invalid KR top-up amount.'},400);
   const description='Покупка '+credit.toLocaleString('ru-RU')+' KR за USDT';
   await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES(?,?,?,'purchase',?,?,?)`).bind(crypto.randomUUID(),order.user_id,credit,description,order.id,now).run();
   return json({ok:true,paid:true,credited:credit});
  }
  if(order.item_type==='course'){
   const titles={"walt-wallet":"WALT — КРИПТОПОРТФЕЛЬ И ВОЗМОЖНОСТИ КОШЕЛЬКА","crypto-market":"КАК РАБОТАЕТ КРИПТОРЫНОК","crypto-wallets":"КОШЕЛЬКИ И БЕЗОПАСНОСТЬ","forex-basics":"ФОРЕКС С НУЛЯ","forex-mt5":"ФОРЕКС В MT5","gold-basics":"ЗОЛОТО: ОСНОВЫ ТОРГОВЛИ","gold-tuda-suda":"ТУДА-СЮДА","algo-mt5":"СОВЕТНИКИ В MT5","algo-strategies":"СТРАТЕГИИ И НАСТРОЙКИ РОБОТОВ","algo-testing":"ТЕСТИРОВАНИЕ РОБОТОВ В MT5","algo-multibot":"MULTIBOT — ФЛАГМАН KRIPTOVIK + MULTIBOT В ПОДАРОК"};
   const title=titles[order.item_id];if(!title)return json({ok:false,error:'Unknown paid course.'},400);
   await env.DB.prepare("INSERT OR IGNORE INTO kv_course_access(user_id,course_id,course_title,access_type,created_at) VALUES(?,?,?,'purchased',?)").bind(order.user_id,order.item_id,title,now).run();
   if(order.item_id==='algo-multibot'){
    await env.DB.prepare(`INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at)
     SELECT ?,?,'robot','robot-multibot','MULTIBOT','active','cryptopay',?,?
     WHERE NOT EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type='robot' AND item_id='robot-multibot' AND status='active')`).bind(crypto.randomUUID(),order.user_id,now,now,order.user_id).run();
   }
  }
  await env.DB.prepare(`INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at)
   SELECT ?,user_id,item_type,item_id,item_title,'active','cryptopay',?,? FROM kv_payment_orders o WHERE o.invoice_id=? AND o.status='paid'
   AND NOT EXISTS(SELECT 1 FROM kv_access_grants g WHERE g.user_id=o.user_id AND g.item_type=o.item_type AND g.item_id=o.item_id AND g.status='active')`).bind(crypto.randomUUID(),now,now,invoiceId).run();
  const purchaseReward=Math.max(0,Math.round(Number(order.amount)||0));
  if(purchaseReward>0){
   await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
    SELECT ?,?,?, 'reward',?,?,? WHERE EXISTS(SELECT 1 FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active')`)
    .bind(crypto.randomUUID(),order.user_id,purchaseReward,'Бонус 10% за покупку: '+order.item_title,'purchase-reward:'+order.id,now,order.user_id,order.item_type,order.item_id).run();
  }
  return json({ok:true,paid:true,rewardKR:purchaseReward});
 }catch(error){return json({ok:false,error:String(error?.message||'Webhook processing failed.')},500);}
}