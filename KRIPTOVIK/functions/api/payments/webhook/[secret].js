import { json } from '../../auth/_utils.js';
function toHex(bytes){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
function safeEqual(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function validSignature(token,raw,signature){
 const tokenHash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const key=await crypto.subtle.importKey('raw',tokenHash,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw));
 return safeEqual(toHex(mac),String(signature||'').toLowerCase());
}
async function ensureTables(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_payment_orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,amount TEXT NOT NULL,fiat TEXT NOT NULL,status TEXT NOT NULL,invoice_id TEXT UNIQUE,pay_url TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,paid_at INTEGER,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
}
export async function onRequestPost({request,env,params}){
 try{
  if(!env.DB||!env.CRYPTOPAY_API_TOKEN)return json({ok:false,error:'Payment service is not configured.'},503);
  const pathSecret=String(env.CRYPTOPAY_WEBHOOK_PATH||'');
  if(!pathSecret||!params?.secret||!safeEqual(String(params.secret),pathSecret))return json({ok:false},404);
  const raw=await request.text(),signature=request.headers.get('crypto-pay-api-signature')||'';
  if(!await validSignature(env.CRYPTOPAY_API_TOKEN,raw,signature))return json({ok:false,error:'Invalid signature.'},401);
  const update=JSON.parse(raw);
  if(update.update_type!=='invoice_paid')return json({ok:true,ignored:true});
  const invoice=update.payload||{},invoiceId=String(invoice.invoice_id||'');
  if(!invoiceId||invoice.status!=='paid')return json({ok:false,error:'Invalid invoice payload.'},400);
  await ensureTables(env);
  const order=await env.DB.prepare('SELECT * FROM kv_payment_orders WHERE invoice_id=? LIMIT 1').bind(invoiceId).first();
  if(!order)return json({ok:true,ignored:true});
  let payload={};try{payload=JSON.parse(invoice.payload||'{}')}catch{}
  if(payload.order_id!==order.id||payload.user_id!==order.user_id||payload.product_id!==order.item_id)return json({ok:false,error:'Invoice payload mismatch.'},400);
  const supportedAssets=['USDT','TON','BTC','ETH','LTC','BNB','TRX','USDC'];
  if(invoice.currency_type!=='fiat'||invoice.fiat!=='USD'||Number(invoice.amount)!==Number(order.amount)||!supportedAssets.includes(String(invoice.paid_asset||'').toUpperCase()))return json({ok:false,error:'Invoice amount or asset mismatch.'},400);
  const now=Math.floor(Date.now()/1000);
  await env.DB.batch([
   env.DB.prepare("UPDATE kv_payment_orders SET status='paid',paid_at=COALESCE(paid_at,?),updated_at=? WHERE invoice_id=? AND status IN ('creating','pending','paid')").bind(now,now,invoiceId),
   env.DB.prepare(`INSERT INTO kv_access_grants(id,user_id,item_type,item_id,item_title,status,granted_by,created_at,updated_at)
    SELECT ?,user_id,item_type,item_id,item_title,'active','cryptopay',?,? FROM kv_payment_orders o
    WHERE o.invoice_id=? AND o.status='paid'
    AND NOT EXISTS(SELECT 1 FROM kv_access_grants g WHERE g.user_id=o.user_id AND g.item_type=o.item_type AND g.item_id=o.item_id AND g.status='active')`).bind(crypto.randomUUID(),now,now,invoiceId)
  ]);
  return json({ok:true,paid:true});
 }catch(error){return json({ok:false,error:String(error?.message||'Webhook processing failed.')},500);}
}
