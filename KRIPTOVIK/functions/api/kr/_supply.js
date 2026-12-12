export const MAX_KR_SUPPLY=100000000000000;

export async function ensureKREconomy(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_supply(
    id TEXT PRIMARY KEY CHECK(id='default'),max_supply INTEGER NOT NULL,
    issued_total INTEGER NOT NULL DEFAULT 0,burned_total INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,
    description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_burn_events(
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),
    source TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_treasury(
    id TEXT PRIMARY KEY CHECK(id='default'),balance INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_treasury(id,balance,updated_at) VALUES('default',0,unixepoch())").run();
  const minted=await env.DB.prepare(`SELECT COALESCE(SUM(CASE WHEN amount>0 AND operation IN ('reward','purchase','admin_credit','owner_issue') THEN amount ELSE 0 END),0) AS total FROM kv_kr_transactions`).first();
  const issued=Math.max(0,Number(minted?.total||0));
  await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_supply(id,max_supply,issued_total,burned_total,updated_at) VALUES('default',?,?,0,unixepoch())").bind(MAX_KR_SUPPLY,issued).run();
  await env.DB.prepare("UPDATE kv_kr_supply SET max_supply=?,issued_total=MAX(issued_total,?),updated_at=unixepoch() WHERE id='default'").bind(MAX_KR_SUPPLY,issued).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_mint_cap BEFORE INSERT ON kv_kr_transactions
    WHEN NEW.amount>0 AND NEW.operation IN ('reward','purchase')
    AND EXISTS(SELECT 1 FROM kv_kr_supply WHERE id='default' AND issued_total+NEW.amount>max_supply)
    BEGIN SELECT RAISE(ABORT,'KR_MAX_SUPPLY_REACHED'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_mint_counter AFTER INSERT ON kv_kr_transactions
    WHEN NEW.amount>0 AND NEW.operation IN ('reward','purchase')
    BEGIN UPDATE kv_kr_supply SET issued_total=issued_total+NEW.amount,updated_at=NEW.created_at WHERE id='default'; END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_burn_counter AFTER INSERT ON kv_kr_burn_events
    BEGIN UPDATE kv_kr_supply SET burned_total=burned_total+NEW.amount,updated_at=NEW.created_at WHERE id='default'; END`).run();
}
