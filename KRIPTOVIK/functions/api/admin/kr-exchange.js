import { json, currentUser, readJson } from '../auth/_utils.js';
import { ensureKREconomy } from '../kr/_supply.js';
const OWNER='nikosip2000';
const NETWORKS=['TRC20','ERC20','TON'];
async function requireOwner(request,env) {
  if(!env.DB)return {error:json({ok:false,error:'База данных не подключена.'},503)};
  const user=await currentUser(request,env);
  if(!user)return {error:json({ok:false,error:'Необходима авторизация.'},401)};
  if(user.role!=='admin'||String(user.login||'').toLowerCase()!==OWNER)return {error:json({ok:false,error:'Недостаточно прав.'},403)};
  return {user};
}
async function ensureTables(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_exchange_settings (
    id TEXT PRIMARY KEY CHECK(id='default'), enabled INTEGER NOT NULL DEFAULT 0,
    rate_kr_per_usdt TEXT NOT NULL DEFAULT '10', min_kr INTEGER NOT NULL DEFAULT 50,
    max_kr INTEGER NOT NULL DEFAULT 30000, allowed_networks TEXT NOT NULL DEFAULT '["TRC20","ERC20","TON"]', updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_exchange_requests (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,kr_amount INTEGER NOT NULL CHECK(kr_amount>0),
    usdt_amount_cents INTEGER NOT NULL CHECK(usdt_amount_cents>0),rate_kr_per_usdt TEXT NOT NULL,
    network TEXT NOT NULL CHECK(network IN ('TRC20','ERC20','TON')),wallet_address TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','paid','cancelled')),
    admin_note TEXT,payout_tx_hash TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,processed_at INTEGER,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_exchange_settings(id,enabled,rate_kr_per_usdt,min_kr,max_kr,allowed_networks,updated_at) VALUES('default',0,'10',50,30000,'[\"TRC20\",\"ERC20\",\"TON\"]',unixepoch())").run();
}
export async function onRequestGet({request,env}) {
  try {
    const auth=await requireOwner(request,env);if(auth.error)return auth.error;
    await ensureTables(env);
    await ensureKREconomy(env);
    const [settings,rows]=await Promise.all([
      env.DB.prepare("SELECT * FROM kv_kr_exchange_settings WHERE id='default'").first(),
      env.DB.prepare(`SELECT r.id,r.user_id AS userId,u.login,u.full_name AS fullName,r.kr_amount AS krAmount,
        r.usdt_amount_cents AS usdtAmountCents,r.rate_kr_per_usdt AS rateKrPerUsdt,r.network,
        r.wallet_address AS walletAddress,r.status,r.admin_note AS adminNote,r.payout_tx_hash AS payoutTxHash,
        r.created_at AS createdAt,r.updated_at AS updatedAt,r.processed_at AS processedAt
        FROM kv_kr_exchange_requests r JOIN kv_users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 200`).all()
    ]);
    let networks=[];try{networks=JSON.parse(settings?.allowed_networks||'[]')}catch{}
    return json({ok:true,settings:{enabled:Number(settings?.enabled||0)===1,rateKrPerUsdt:String(settings?.rate_kr_per_usdt||'10'),minKr:Number(settings?.min_kr||50),maxKr:Number(settings?.max_kr||30000),allowedNetworks:networks},requests:rows.results||[]});
  } catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить заявки обмена.')},500);}
}
export async function onRequestPatch({request,env}) {
  try {
    const auth=await requireOwner(request,env);if(auth.error)return auth.error;
    await ensureTables(env);
    const body=await readJson(request),now=Math.floor(Date.now()/1000);
    if(body.action==='settings'){
      const rate=String(body.rateKrPerUsdt??'10').trim(),min=Number(body.minKr),max=Number(body.maxKr);
      const networks=Array.isArray(body.allowedNetworks)?[...new Set(body.allowedNetworks.filter(x=>NETWORKS.includes(x)))]:NETWORKS;
      if(!/^\d+(\.\d{1,6})?$/.test(rate)||Number(rate)<=0||!Number.isSafeInteger(min)||!Number.isSafeInteger(max)||min<1||max<min||max>1000000000||!networks.length)
        return json({ok:false,error:'Проверь курс, лимиты и доступные сети.'},400);
      await env.DB.prepare("UPDATE kv_kr_exchange_settings SET enabled=?,rate_kr_per_usdt=?,min_kr=?,max_kr=?,allowed_networks=?,updated_at=? WHERE id='default'")
        .bind(body.enabled===true?1:0,rate,min,max,JSON.stringify(networks),now).run();
      return json({ok:true});
    }
    const id=String(body.id||'').trim(),action=String(body.action||''),note=String(body.note||'').trim().slice(0,500);
    if(!id)return json({ok:false,error:'Не указана заявка.'},400);
    const row=await env.DB.prepare('SELECT id,user_id,kr_amount,status FROM kv_kr_exchange_requests WHERE id=?').bind(id).first();
    if(!row)return json({ok:false,error:'Заявка не найдена.'},404);
    if(action==='approve'){
      const result=await env.DB.prepare("UPDATE kv_kr_exchange_requests SET status='approved',admin_note=?,updated_at=?,processed_at=? WHERE id=? AND status='pending'")
        .bind(note||null,now,now,id).run();
      if(!result.meta?.changes)return json({ok:false,error:'Заявка уже обработана или её статус изменился.'},409);
      return json({ok:true,status:'approved'});
    }
    if(action==='reject'){
      const refundRef='kr-exchange-refund:'+id;
      const refund=env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
        SELECT ?,?,?,'exchange_refund',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_exchange_requests WHERE id=? AND status='pending')`)
        .bind(crypto.randomUUID(),row.user_id,row.kr_amount,'Возврат KR по отклонённой заявке на обмен',refundRef,now,id);
      const update=env.DB.prepare("UPDATE kv_kr_exchange_requests SET status='rejected',admin_note=?,updated_at=?,processed_at=? WHERE id=? AND status='pending' AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)")
        .bind(note||null,now,now,id,refundRef);
      const results=await env.DB.batch([refund,update]);
      if(!results?.[1]?.meta?.changes)return json({ok:false,error:'Не удалось отклонить заявку или она уже обработана.'},409);
      return json({ok:true,status:'rejected',refundedKR:row.kr_amount});
    }
    if(action==='cancel_approved'){
      if(row.status!=='approved')return json({ok:false,error:'Отменить можно только одобренную, но ещё не выплаченную заявку.'},409);
      const refundRef='kr-exchange-cancel-refund:'+id;
      const refund=env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
        SELECT ?,?,?,'exchange_refund',?,?,? WHERE EXISTS(SELECT 1 FROM kv_kr_exchange_requests WHERE id=? AND status='approved')`)
        .bind(crypto.randomUUID(),row.user_id,row.kr_amount,'Возврат KR: одобренная заявка на вывод отменена',refundRef,now,id);
      const update=env.DB.prepare("UPDATE kv_kr_exchange_requests SET status='cancelled',admin_note=?,updated_at=?,processed_at=? WHERE id=? AND status='approved' AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)")
        .bind(note||null,now,now,id,refundRef);
      const results=await env.DB.batch([refund,update]);
      if(!results?.[1]?.meta?.changes)return json({ok:false,error:'Не удалось отменить заявку или её статус уже изменился.'},409);
      return json({ok:true,status:'cancelled',refundedKR:row.kr_amount});
    }
    if(action==='paid'){
      const tx=String(body.payoutTxHash||'').trim();
      if(row.status!=='approved')return json({ok:false,error:'Выплатить можно только одобренную заявку.'},409);
      if(tx.length<8||tx.length>180||/[\s<>]/.test(tx))return json({ok:false,error:'Укажи корректный TXID транзакции.'},400);
      const result=await env.DB.prepare("UPDATE kv_kr_exchange_requests SET status='paid',payout_tx_hash=?,admin_note=?,updated_at=?,processed_at=? WHERE id=? AND status='approved'")
        .bind(tx,note||null,now,now,id).run();
      if(!result.meta?.changes)return json({ok:false,error:'Статус заявки уже изменился.'},409);
      return json({ok:true,status:'paid'});
    }
    return json({ok:false,error:'Неизвестное действие.'},400);
  } catch(error){return json({ok:false,error:String(error?.message||'Не удалось обработать заявку.')},500);}
}
