import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet, onRequestPost } from '../KRIPTOVIK/functions/api/kr/game.js';
import { sha256 } from '../KRIPTOVIK/functions/api/auth/_utils.js';

class D1Statement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new D1Statement(this.db, this.sql, values); }
  run() { const r=this.db.prepare(this.sql).run(...this.values); return {meta:{changes:Number(r.changes||0)}}; }
  first() { return this.db.prepare(this.sql).get(...this.values) || null; }
  all() { return {results:this.db.prepare(this.sql).all(...this.values)}; }
}
class D1Compat {
  constructor(db) { this.db=db; }
  prepare(sql) { return new D1Statement(this.db,sql); }
  batch(statements) {
    this.db.exec('BEGIN');
    try { const results=statements.map(s=>s.run()); this.db.exec('COMMIT'); return results; }
    catch(e) { this.db.exec('ROLLBACK'); throw e; }
  }
}

// Keep the clock still: crossing a regeneration tick between GET and tap
// used to make the exact energy debit assertion depend on runner speed.
mock.timers.enable({apis:['Date'], now: new Date('2026-01-01T12:00:00Z')});

const raw=new DatabaseSync(':memory:');
raw.exec('PRAGMA foreign_keys=ON');
raw.exec('CREATE TABLE kv_users(id TEXT PRIMARY KEY,login TEXT NOT NULL,display_name TEXT,full_name TEXT,phone TEXT,avatar_data TEXT,role TEXT,status TEXT,account_type TEXT,achievements_json TEXT)');
raw.exec('CREATE TABLE kv_sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,token_hash TEXT NOT NULL,expires_at INTEGER NOT NULL)');
raw.exec('CREATE TABLE kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount REAL NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL)');
const userId='test-user-kr-tap',token='kr-tap-integration-session',now=Math.floor(Date.now()/1000);
raw.prepare('INSERT INTO kv_users(id,login,display_name,full_name,phone,role,status,account_type,achievements_json) VALUES(?,?,?,?,?,?,?,?,?)').run(userId,'testuser','Test User','Test User','','user','Новичок','client','[]');
raw.prepare('INSERT INTO kv_sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)').run('session-1',userId,await sha256(token),now+3600);
raw.prepare('INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES(?,?,?,?,?,?,?)').run('legacy-positive',userId,3.8,'purchase','legacy fractional balance','legacy-positive',now);
raw.prepare('INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES(?,?,?,?,?,?,?)').run('legacy-negative',userId,-5.2,'burn','legacy negative balance','legacy-negative',now);

// Recreate the legacy tables that caused previous production migrations to fail.
const day=new Date().toISOString().slice(0,10);
raw.exec('CREATE TABLE kv_kr_game_state(user_id TEXT PRIMARY KEY,score INTEGER NOT NULL,day TEXT NOT NULL,daily_points INTEGER NOT NULL,daily_mined_kr INTEGER NOT NULL,energy INTEGER NOT NULL,last_energy_at INTEGER NOT NULL,power INTEGER NOT NULL,max_energy INTEGER NOT NULL,regen_seconds INTEGER NOT NULL,updated_at INTEGER NOT NULL)');
raw.prepare('INSERT INTO kv_kr_game_state VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(userId,123,day,123,0,800,now,2,1500,2,now);
raw.exec('CREATE TABLE kv_kr_game_claims(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,task_id TEXT NOT NULL,reward INTEGER NOT NULL,created_at INTEGER NOT NULL)');
raw.prepare('INSERT INTO kv_kr_game_claims VALUES(?,?,?,?,?)').run('legacy-claim-1',userId,'old-daily-task',0,now);

const env={DB:new D1Compat(raw)},cookie='kv_session='+token;
const unauth=await onRequestGet({request:new Request('https://test.local/api/kr/game'),env});
assert.equal(unauth.status,401,'game API must require a logged-in session');
async function getState(){
 const response=await onRequestGet({request:new Request('https://test.local/api/kr/game',{headers:{cookie}}),env});
 const data=await response.json();assert.equal(response.status,200,'GET failed: '+JSON.stringify(data));assert.equal(data.ok,true);return data;
}
async function post(data){
 const response=await onRequestPost({request:new Request('https://test.local/api/kr/game',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(data)}),env});
 return {status:response.status,data:await response.json()};
}
let state=await getState();
assert.equal(state.balance,0,'legacy fractional and negative ledger balance must be normalized and corrected to zero');
assert.equal(raw.prepare("SELECT amount FROM kv_kr_transactions WHERE id='legacy-positive'").get().amount,3,'legacy fractional KR must be truncated to integer');
assert.equal(raw.prepare("SELECT amount FROM kv_kr_transactions WHERE id='legacy-negative'").get().amount,-5,'legacy negative transaction must be integer-normalized');
assert.equal(raw.prepare("SELECT amount FROM kv_kr_transactions WHERE reference_id=?").get('kr-negative-balance-correction:'+userId).amount,2,'negative legacy balance correction must be recorded');
assert.equal(state.state.points,123,'legacy points migration');
assert.equal(state.state.tapPower,2,'legacy tap power migration');
assert.equal(state.state.energyMax,1500,'legacy max energy migration');
assert.ok(state.state.energy>=800,'legacy energy migration');
assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM kv_kr_game_claims_v2 WHERE claim_id='legacy:legacy-claim-1'").get().n,1,'legacy claim migration');

let result=await post({action:'tap',count:3,requestId:'tap-idempotency-001'});
assert.equal(result.status,200,'tap failed: '+JSON.stringify(result.data));
assert.equal(result.data.state.points,129,'tap points');
assert.equal(result.data.state.totalTaps,3,'tap counter');
assert.equal(result.data.state.energy,state.state.energy-3,'energy debit');

raw.close();
mock.timers.reset();
console.log('KR TAP D1 integration passed.');
