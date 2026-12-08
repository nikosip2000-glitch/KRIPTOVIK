import { json, currentUser } from '../auth/_utils.js';
const PRODUCTS={
'kr-topup-100':{type:'kr_topup',title:'100 KR',amount:'10.00'},
'kr-topup-250':{type:'kr_topup',title:'250 KR',amount:'25.00'},
'kr-topup-500':{type:'kr_topup',title:'500 KR',amount:'42.50'},
'kr-topup-1000':{type:'kr_topup',title:'1 000 KR',amount:'85.00'},
'kr-topup-2500':{type:'kr_topup',title:'2 500 KR',amount:'200.00'},
'indicator-momentum-master':{type:'indicator',title:'MOMENTUM MASTER',amount:'65.00'},
'indicator-kr-wavebeast':{type:'indicator',title:'WAVE BEAST',amount:'42.00'},
'indicator-kr-pulseriot':{type:'indicator',title:'PULSE RIOT',amount:'74.00'},
'indicator-kr-trendreaper':{type:'indicator',title:'TREND REAPER',amount:'51.00'},
'indicator-kr-shadowflow':{type:'indicator',title:'SHADOW FLOW',amount:'38.00'},
'indicator-kr-liquidityghost':{type:'indicator',title:'LIQUIDITY GHOST',amount:'68.00'},
'indicator-kr-voltrage':{type:'indicator',title:'VOLT RAGE',amount:'25.00'},
'indicator-kr-reversalchaos':{type:'indicator',title:'REVERSAL CHAOS',amount:'33.00'},
'indicator-kr-breakoutbeast':{type:'indicator',title:'BREAKOUT BEAST',amount:'49.00'},
'indicator-kr-marketpredator':{type:'indicator',title:'MARKET PREDATOR',amount:'47.00'},
'robot-multibot':{type:'robot',title:'MULTIBOT',amount:'1000.00'},
'robot-dxy':{type:'robot',title:'DXY',amount:'700.00'},
'robot-gold-breakout':{type:'robot',title:'GOLD BREAKOUT',amount:'500.00'},
'robot-night-scalper-pro':{type:'robot',title:'NIGHT SCALPER PRO',amount:'450.00'},
'robot-crypto-momentum-bot':{type:'robot',title:'CRYPTO MOMENTUM BOT',amount:'650.00'},
'robot-liquidity-reversal':{type:'robot',title:'LIQUIDITY REVERSAL',amount:'550.00'},
'robot-tuda-syuda-auto-ea':{type:'robot',title:'TUDA-SYUDA AUTO EA',amount:'850.00'},
'robot-swing-trend-hunter':{type:'robot',title:'SWING TREND HUNTER',amount:'480.00'},
'robot-smart-prop-helper':{type:'robot',title:'SMART PROP HELPER',amount:'320.00'},
"walt-wallet":{type:'course',title:"WALT — КРИПТОПОРТФЕЛЬ И ВОЗМОЖНОСТИ КОШЕЛЬКА",amount:"100.00"},
"crypto-market":{type:'course',title:"КАК РАБОТАЕТ КРИПТОРЫНОК",amount:"100.00"},
"crypto-wallets":{type:'course',title:"КОШЕЛЬКИ И БЕЗОПАСНОСТЬ",amount:"40.00"},
"forex-basics":{type:'course',title:"ФОРЕКС С НУЛЯ",amount:"100.00"},
"forex-mt5":{type:'course',title:"ФОРЕКС В MT5",amount:"100.00"},
"gold-basics":{type:'course',title:"ЗОЛОТО: ОСНОВЫ ТОРГОВЛИ",amount:"245.00"},
"gold-tuda-suda":{type:'course',title:"ТУДА-СЮДА",amount:"500.00"},
"algo-mt5":{type:'course',title:"СОВЕТНИКИ В MT5",amount:"25.00"},
"algo-strategies":{type:'course',title:"СТРАТЕГИИ И НАСТРОЙКИ РОБОТОВ",amount:"75.00"},
"algo-testing":{type:'course',title:"ТЕСТИРОВАНИЕ РОБОТОВ В MT5",amount:"50.00"},
"algo-multibot":{type:'course',title:"MULTIBOT — ФЛАГМАН KRIPTOVIK + MULTIBOT В ПОДАРОК",amount:"1000.00"}
};
async function ensureTables(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_payment_orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,amount TEXT NOT NULL,fiat TEXT NOT NULL,status TEXT NOT NULL,invoice_id TEXT UNIQUE,pay_url TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,paid_at INTEGER,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_payment_orders_user ON kv_payment_orders(user_id,created_at)').run();
}
export async function onRequestPost({request,env}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  if(!env.CRYPTOPAY_API_TOKEN)return json({ok:false,error:'Crypto Pay не настроен.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  const body=await request.json().catch(()=>({}));
  let productId=String(body.productId||body.courseId||''),product=PRODUCTS[productId];
  if(body.krAmount!==undefined){
   const amount=Number(body.krAmount);
   if(!Number.isSafeInteger(amount)||amount<50||amount>30000)return json({ok:false,error:'Количество KR должно быть целым числом от 50 до 30 000.'},400);
   if(body.productId||body.courseId)return json({ok:false,error:'Некорректный запрос покупки KR.'},400);
   const price=(amount*0.1).toFixed(2);
   productId='kr-custom-'+amount;
   product={type:'kr_topup',title:amount.toLocaleString('ru-RU')+' KR',amount:price};
  }
  if(!product)return json({ok:false,error:'Неизвестный товар или курс.'},400);
  await ensureTables(env);
  if(product.type!=='kr_topup'){
   const owned=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type=? AND item_id=? AND status='active' LIMIT 1").bind(user.id,product.type,productId).first();
   if(owned)return json({ok:false,alreadyOwned:true,error:'Доступ уже выдан.'},409);
  }
  const now=Math.floor(Date.now()/1000),orderId=crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO kv_payment_orders(id,user_id,item_type,item_id,item_title,amount,fiat,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'creating',?,?)`).bind(orderId,user.id,product.type,productId,product.title,product.amount,'USD',now,now).run();
  const siteUrl=new URL(request.url).origin;
  const invoiceResponse=await fetch('https://pay.crypt.bot/api/createInvoice',{method:'POST',headers:{'Crypto-Pay-API-Token':env.CRYPTOPAY_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({currency_type:'fiat',fiat:'USD',amount:product.amount,swap_to:'USDT',description:'KRIPTOVIK — '+product.title,payload:JSON.stringify({order_id:orderId,user_id:user.id,product_id:productId}),allow_comments:false,allow_anonymous:false,expires_in:3600,paid_btn_name:'callback',paid_btn_url:siteUrl+(product.type==='kr_topup'?'/cabinet/#kr':'/cabinet/#courses')})});
  const invoiceData=await invoiceResponse.json().catch(()=>({}));
  if(!invoiceResponse.ok||!invoiceData.ok||!invoiceData.result){await env.DB.prepare("UPDATE kv_payment_orders SET status='failed',updated_at=? WHERE id=?").bind(Math.floor(Date.now()/1000),orderId).run();return json({ok:false,error:invoiceData.error?.name||invoiceData.error||'Crypto Pay не смог создать счёт.'},502);}
  const invoice=invoiceData.result,payUrl=invoice.web_app_invoice_url||invoice.bot_invoice_url;
  if(!payUrl||!/^https:\/\//i.test(payUrl)){await env.DB.prepare("UPDATE kv_payment_orders SET status='failed',updated_at=? WHERE id=?").bind(Math.floor(Date.now()/1000),orderId).run();return json({ok:false,error:'Crypto Pay не вернул безопасную ссылку.'},502);}
  await env.DB.prepare("UPDATE kv_payment_orders SET status='pending',invoice_id=?,pay_url=?,updated_at=? WHERE id=?").bind(String(invoice.invoice_id),payUrl,Math.floor(Date.now()/1000),orderId).run();
  return json({ok:true,orderId,invoiceId:String(invoice.invoice_id),payUrl,expiresAt:invoice.expiration_date||null},201);
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось создать счёт.')},500);}
}