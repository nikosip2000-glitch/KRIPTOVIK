import { json, currentUser, readJson } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';

const NETWORKS = new Set(['TRC20','ERC20','TON']);
async function ensureTables(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_exchange_settings (
    id TEXT PRIMARY KEY CHECK (id='default'), enabled INTEGER NOT NULL DEFAULT 0,
    rate_kr_per_usdt TEXT NOT NULL DEFAULT '10', min_kr INTEGER NOT NULL DEFAULT 50,
    max_kr INTEGER NOT NULL DEFAULT 30000,
    allowed_networks TEXT NOT NULL DEFAULT '["TRC20","ERC20","TON"]', updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_exchange_requests (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kr_amount INTEGER NOT NULL CHECK(kr_amount>0),
    usdt_amount_cents INTEGER NOT NULL CHECK(usdt_amount_cents>0), rate_kr_per_usdt TEXT NOT NULL,
    network TEXT NOT NULL CHECK(network IN ('TRC20','ERC20','TON')), wallet_address TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','paid','cancelled')),
    admin_note TEXT, payout_tx_hash TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    processed_at INTEGER, FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_exchange_settings(id,enabled,rate_kr_per_usdt,min_kr,max_kr,allowed_networks,updated_at) VALUES('default',0,'10',50,30000,'[\"TRC20\",\"ERC20\",\"TON\"]',unixepoch())").run();
}
function safeSettings(row) {
  let networks=[]; try { networks=JSON.parse(row?.allowed_networks||'[]'); } catch {}
  return { enabled:Number(row?.enabled||0)===1, rateKrPerUsdt:String(row?.rate_kr_per_usdt||'10'),
    minKr:Number(row?.min_kr||50), maxKr:Number(row?.max_kr||30000),
    allowedNetworks:networks.filter(x=>NETWORKS.has(x)) };
}
export async function onRequestGet({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env); if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await ensureTables(env);
    await ensureKREconomy(env);
    const [setting,rows]=await Promise.all([
      env.DB.prepare("SELECT * FROM kv_kr_exchange_settings WHERE id='default'").first(),
      env.DB.prepare('SELECT id,kr_amount AS krAmount,usdt_amount_cents AS usdtAmountCents,rate_kr_per_usdt AS rateKrPerUsdt,network,wallet_address AS walletAddress,status,admin_note AS adminNote,payout_tx_hash AS payoutTxHash,created_at AS createdAt,updated_at AS updatedAt,processed_at AS processedAt FROM kv_kr_exchange_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(user.id).all()
    ]);
    return json({ok:true,settings:safeSettings(setting),requests:rows.results||[]});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось загрузить обмен KR.')},500); }
}
export async function onRequestPost({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env); if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await ensureTables(env);
    const body=await readJson(request);
    const setting=await env.DB.prepare("SELECT * FROM kv_kr_exchange_settings WHERE id='default'").first();
    const cfg=safeSettings(setting);
    if(!cfg.enabled)return json({ok:false,disabled:true,error:'Обмен KR на USDT пока отключён.'},403);
    const amount=Number(body.krAmount),network=String(body.network||''),address=String(body.walletAddress||'').trim();
    if(!Number.isSafeInteger(amount)||amount<cfg.minKr||amount>cfg.maxKr)return json({ok:false,error:'Сумма KR не соответствует установленным лимитам.'},400);
    if(!cfg.allowedNetworks.includes(network))return json({ok:false,error:'Эта сеть сейчас недоступна.'},400);
    if(address.length<12||address.length>180||/[<>\s]/.test(address))return json({ok:false,error:'Проверь адрес кошелька.'},400);
    const rate=Number(cfg.rateKrPerUsdt);
    if(!Number.isFinite(rate)||rate<=0)return json({ok:false,error:'Курс обмена не настроен.'},503);
    const cents=Math.round(amount*100/rate);
    if(!Number.isSafeInteger(cents)||cents<1)return json({ok:false,error:'Сумма USDT слишком мала.'},400);
    const now=Math.floor(Date.now()/1000),id=crypto.randomUUID(),ref='kr-exchange:'+id;
    const debit=env.DB.prepare(`INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
      SELECT ?,?,-?,'exchange_reserve',?,?,? WHERE
      (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?`)
      .bind(crypto.randomUUID(),user.id,amount,'Резерв KR для заявки на обмен USDT',ref,now,user.id,amount);
    const create=env.DB.prepare(`INSERT INTO kv_kr_exchange_requests(id,user_id,kr_amount,usdt_amount_cents,rate_kr_per_usdt,network,wallet_address,status,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,'pending',?,? WHERE EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`)
      .bind(id,user.id,amount,cents,cfg.rateKrPerUsdt,network,address,now,now,ref);
    const result=await env.DB.batch([debit,create]);
    if(!result?.[0]?.meta?.changes||!result?.[1]?.meta?.changes)return json({ok:false,error:'Недостаточно KR на балансе.'},409);
    return json({ok:true,request:{id,krAmount:amount,usdtAmountCents:cents,network,status:'pending',createdAt:now}});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось создать заявку на обмен.')},500); }
}
