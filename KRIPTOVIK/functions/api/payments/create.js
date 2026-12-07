import { json, currentUser } from '../auth/_utils.js';
const PRODUCT={id:'indicator-momentum-master',type:'indicator',title:'MOMENTUM MASTER',amount:'65.00',fiat:'USD'};
async function ensureTables(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_payment_orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,amount TEXT NOT NULL,fiat TEXT NOT NULL,status TEXT NOT NULL,invoice_id TEXT UNIQUE,pay_url TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,paid_at INTEGER,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_payment_orders_user ON kv_payment_orders(user_id,created_at)').run();
}
export async function onRequestPost({request,env}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  if(!env.CRYPTOPAY_API_TOKEN)return json({ok:false,error:'Тестовый Crypto Pay API Token ещё не добавлен в Cloudflare Secrets.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  const body=await request.json().catch(()=>({}));if(body.productId!==PRODUCT.id)return json({ok:false,error:'Неизвестный товар.'},400);
  await ensureTables(env);
  const owned=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type='indicator' AND item_id=? AND status='active' LIMIT 1").bind(user.id,PRODUCT.id).first();
  if(owned)return json({ok:false,alreadyOwned:true,error:'Этот индикатор уже есть в разделе «Мои покупки».'},409);
  const now=Math.floor(Date.now()/1000),orderId=crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO kv_payment_orders(id,user_id,item_type,item_id,item_title,amount,fiat,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'creating',?,?)`).bind(orderId,user.id,PRODUCT.type,PRODUCT.id,PRODUCT.title,PRODUCT.amount,PRODUCT.fiat,now,now).run();
  const siteUrl=new URL(request.url).origin;
  const invoiceResponse=await fetch('https://testnet-pay.crypt.bot/api/createInvoice',{method:'POST',headers:{'Crypto-Pay-API-Token':env.CRYPTOPAY_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({currency_type:'fiat',fiat:PRODUCT.fiat,amount:PRODUCT.amount,accepted_assets:'JET',description:'KRIPTOVIK — MOMENTUM MASTER',payload:JSON.stringify({order_id:orderId,user_id:user.id,product_id:PRODUCT.id}),allow_comments:false,allow_anonymous:false,expires_in:3600,paid_btn_name:'callback',paid_btn_url:siteUrl+'/cabinet/#purchases'})});
  const invoiceData=await invoiceResponse.json().catch(()=>({}));
  if(!invoiceResponse.ok||!invoiceData.ok||!invoiceData.result){await env.DB.prepare("UPDATE kv_payment_orders SET status='failed',updated_at=? WHERE id=?").bind(Math.floor(Date.now()/1000),orderId).run();return json({ok:false,error:invoiceData.error?.name||invoiceData.error||'Crypto Pay не смог создать тестовый счёт.'},502);}
  const invoice=invoiceData.result,payUrl=invoice.web_app_invoice_url||invoice.bot_invoice_url;
  if(!payUrl||!/^https:\/\//i.test(payUrl)){await env.DB.prepare("UPDATE kv_payment_orders SET status='failed',updated_at=? WHERE id=?").bind(Math.floor(Date.now()/1000),orderId).run();return json({ok:false,error:'Crypto Pay не вернул безопасную ссылку на оплату.'},502);}
  await env.DB.prepare("UPDATE kv_payment_orders SET status='pending',invoice_id=?,pay_url=?,updated_at=? WHERE id=?").bind(String(invoice.invoice_id),payUrl,Math.floor(Date.now()/1000),orderId).run();
  return json({ok:true,orderId,invoiceId:String(invoice.invoice_id),payUrl,expiresAt:invoice.expiration_date||null},201);
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось создать счёт на оплату.')},500);}
}
