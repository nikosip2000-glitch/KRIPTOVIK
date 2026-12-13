export const MAX_KR_SUPPLY=100000000000000;

let economyReadyPromise=null;
export async function ensureKREconomy(env){
  if(!economyReadyPromise){
    economyReadyPromise=ensureKREconomyOnce(env).catch(error=>{economyReadyPromise=null;throw error;});
  }
  return economyReadyPromise;
}
async function ensureKREconomyOnce(env){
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
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kr_transactions_user_created ON kv_kr_transactions(user_id,created_at DESC)').run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_treasury(
    id TEXT PRIMARY KEY CHECK(id='default'),balance INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_schema_migrations(
    migration_id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL
  )`).run();
  const migration=await env.DB.prepare('SELECT migration_id FROM kv_kr_schema_migrations WHERE migration_id=?').bind('kr-economy-ledger-v1').first();
  if(migration)return;
  await env.DB.prepare("INSERT OR IGNORE INTO kv_kr_treasury(id,balance,updated_at) VALUES('default',0,unixepoch())").run();
  // Normalize every stored KR amount across all accounts before balances are read.
  // SQLite INTEGER affinity alone does not reject fractional REAL values.
  await env.DB.prepare("UPDATE kv_kr_transactions SET amount=CAST(amount AS INTEGER) WHERE amount<>CAST(amount AS INTEGER)").run();
  await env.DB.prepare("UPDATE kv_kr_burn_events SET amount=CAST(amount AS INTEGER) WHERE amount<>CAST(amount AS INTEGER)").run();
  await env.DB.prepare("UPDATE kv_kr_supply SET issued_total=CAST(issued_total AS INTEGER),burned_total=CAST(burned_total AS INTEGER),max_supply=CAST(max_supply AS INTEGER) WHERE id='default'").run();
  await env.DB.prepare("UPDATE kv_kr_treasury SET balance=CAST(balance AS INTEGER) WHERE balance<>CAST(balance AS INTEGER)").run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_supply_integer_insert BEFORE INSERT ON kv_kr_supply
    WHEN NEW.max_supply<>CAST(NEW.max_supply AS INTEGER) OR NEW.issued_total<>CAST(NEW.issued_total AS INTEGER) OR NEW.burned_total<>CAST(NEW.burned_total AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_supply_integer_update BEFORE UPDATE OF max_supply,issued_total,burned_total ON kv_kr_supply
    WHEN NEW.max_supply<>CAST(NEW.max_supply AS INTEGER) OR NEW.issued_total<>CAST(NEW.issued_total AS INTEGER) OR NEW.burned_total<>CAST(NEW.burned_total AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_treasury_integer_insert BEFORE INSERT ON kv_kr_treasury
    WHEN NEW.balance<>CAST(NEW.balance AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_treasury_integer_update BEFORE UPDATE OF balance ON kv_kr_treasury
    WHEN NEW.balance<>CAST(NEW.balance AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_transactions_integer_insert BEFORE INSERT ON kv_kr_transactions
    WHEN NEW.amount<>CAST(NEW.amount AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_transactions_integer_update BEFORE UPDATE OF amount ON kv_kr_transactions
    WHEN NEW.amount<>CAST(NEW.amount AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  // A KR account can never go below zero. This database trigger is the final
  // guard for every API route, including concurrent debits from separate features.
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_transactions_no_negative_insert
    BEFORE INSERT ON kv_kr_transactions
    WHEN NEW.amount<0 AND
      COALESCE((SELECT SUM(amount) FROM kv_kr_transactions WHERE user_id=NEW.user_id),0)+NEW.amount<0
    BEGIN SELECT RAISE(ABORT,'KR_INSUFFICIENT_BALANCE'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_transactions_no_negative_update
    BEFORE UPDATE OF amount,user_id ON kv_kr_transactions
    WHEN NEW.amount<0 AND
      COALESCE((SELECT SUM(amount) FROM kv_kr_transactions WHERE user_id=NEW.user_id AND id<>OLD.id),0)+NEW.amount<0
    BEGIN SELECT RAISE(ABORT,'KR_INSUFFICIENT_BALANCE'); END`).run();

  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_burn_integer_insert BEFORE INSERT ON kv_kr_burn_events
    WHEN NEW.amount<>CAST(NEW.amount AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_burn_integer_update BEFORE UPDATE OF amount ON kv_kr_burn_events
    WHEN NEW.amount<>CAST(NEW.amount AS INTEGER)
    BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  const exchangeTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kv_kr_exchange_requests'").first();
  if(exchangeTable){
    await env.DB.prepare("UPDATE kv_kr_exchange_requests SET kr_amount=CAST(kr_amount AS INTEGER) WHERE kr_amount<>CAST(kr_amount AS INTEGER)").run();
    await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_exchange_integer_insert BEFORE INSERT ON kv_kr_exchange_requests
      WHEN NEW.kr_amount<>CAST(NEW.kr_amount AS INTEGER)
      BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
    await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_exchange_integer_update BEFORE UPDATE OF kr_amount ON kv_kr_exchange_requests
      WHEN NEW.kr_amount<>CAST(NEW.kr_amount AS INTEGER)
      BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
  }
  const usersTable=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kv_users'").first();
  if(usersTable){
    const userCols=await env.DB.prepare('PRAGMA table_info("kv_users")').all();
    if((userCols.results||[]).some(x=>x.name==='kr_balance')){
      await env.DB.prepare("UPDATE kv_users SET kr_balance=CAST(kr_balance AS INTEGER) WHERE kr_balance<>CAST(kr_balance AS INTEGER)").run();
      await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_users_kr_balance_integer_insert BEFORE INSERT ON kv_users
        WHEN NEW.kr_balance IS NOT NULL AND NEW.kr_balance<>CAST(NEW.kr_balance AS INTEGER)
        BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
      await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_users_kr_balance_integer_update BEFORE UPDATE OF kr_balance ON kv_users
        WHEN NEW.kr_balance IS NOT NULL AND NEW.kr_balance<>CAST(NEW.kr_balance AS INTEGER)
        BEGIN SELECT RAISE(ABORT,'KR_AMOUNT_MUST_BE_INTEGER'); END`).run();
      await env.DB.prepare("UPDATE kv_users SET kr_balance=0 WHERE kr_balance<0").run();
      await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_users_kr_balance_nonnegative_insert BEFORE INSERT ON kv_users
        WHEN NEW.kr_balance IS NOT NULL AND NEW.kr_balance<0
        BEGIN SELECT RAISE(ABORT,'KR_INSUFFICIENT_BALANCE'); END`).run();
      await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_users_kr_balance_nonnegative_update BEFORE UPDATE OF kr_balance ON kv_users
        WHEN NEW.kr_balance IS NOT NULL AND NEW.kr_balance<0
        BEGIN SELECT RAISE(ABORT,'KR_INSUFFICIENT_BALANCE'); END`).run();

    }
  }

  // Repair any legacy negative account once, preserving the original ledger
  // and recording a visible zero-balance correction instead of deleting history.
  await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions
    (id,user_id,amount,operation,description,reference_id,created_at)
    SELECT lower(hex(randomblob(16))),u.id,-SUM(t.amount),'balance_correction',
      'Корректировка: восстановление минимального нулевого баланса',
      'kr-negative-balance-correction:'||u.id,unixepoch()
    FROM kv_users u JOIN kv_kr_transactions t ON t.user_id=u.id
    GROUP BY u.id HAVING SUM(t.amount)<0`).run();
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
  await env.DB.prepare('INSERT OR IGNORE INTO kv_kr_schema_migrations(migration_id,applied_at) VALUES(?,unixepoch())').bind('kr-economy-ledger-v1').run();
}
