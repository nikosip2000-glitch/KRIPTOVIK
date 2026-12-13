import assert from 'node:assert/strict';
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
const bossId=raw.prepare('SELECT boss_id FROM kv_kr_game_boss_v1 ORDER BY starts_at DESC LIMIT 1').get().boss_id;
assert.equal(raw.prepare('SELECT damage FROM kv_kr_game_boss_damage_v1 WHERE boss_id=? AND user_id=?').get(bossId,userId).damage,6,'tap damage must be recorded once on the weekly boss');
raw.prepare('UPDATE kv_kr_game_state_v2 SET energy=0,energy_updated=? WHERE user_id=?').run(now+60,userId);
const repeated=await post({action:'tap',count:3,requestId:'tap-idempotency-001'});
assert.equal(repeated.status,200,'idempotent tap retry must succeed even after energy was spent');
assert.equal(repeated.data.duplicate,true,'accepted retry should be marked duplicate');
assert.equal(repeated.data.state.points,129,'duplicate tap awarded points');
assert.equal(repeated.data.state.totalTaps,3,'duplicate tap counted twice');
assert.equal(raw.prepare('SELECT damage FROM kv_kr_game_boss_damage_v1 WHERE boss_id=? AND user_id=?').get(bossId,userId).damage,6,'duplicate tap must not damage boss twice');

raw.prepare('UPDATE kv_kr_game_state_v2 SET day_points=9950,daily_kr_paid=0 WHERE user_id=?').run(userId);
result=await post({action:'daily'});
assert.equal(result.status,200,'daily reward failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,1,'daily bonus threshold must issue a whole KR');
assert.equal(raw.prepare('SELECT daily_kr_paid FROM kv_kr_game_state_v2 WHERE user_id=?').get(userId).daily_kr_paid,1,'daily KR payout counter must advance to one');
const dailyPoints=result.data.state.points;
const dailyAgain=await post({action:'daily'});
assert.equal(dailyAgain.status,409,'daily reward repeated');
assert.equal(dailyAgain.data.state.points,dailyPoints,'daily reward duplicated');

raw.prepare('UPDATE kv_kr_game_state_v2 SET day_taps=250,points_total=1000,energy=1000,energy_max=1000,tap_power=10000 WHERE user_id=?').run(userId);
result=await post({action:'dailyQuest',questId:'daily-250'});
assert.equal(result.status,200,'daily quest failed: '+JSON.stringify(result.data));
const questPoints=result.data.state.points;
const questAgain=await post({action:'dailyQuest',questId:'daily-250'});
assert.equal(questAgain.status,409,'daily quest repeated');
assert.equal(questAgain.data.state.points,questPoints,'daily quest duplicated');

result=await post({action:'mission',missionId:'tap-1000'});
assert.equal(result.status,200,'mission failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,2,'mission KR reward not credited after daily mining KR');
const missionAgain=await post({action:'mission',missionId:'tap-1000'});
assert.equal(missionAgain.status,409,'mission repeated');

raw.prepare('UPDATE kv_kr_game_state_v2 SET tap_power=1 WHERE user_id=?').run(userId);
const noFunds=await post({action:'upgrade',upgrade:'power'});
assert.equal(noFunds.status,409,'upgrade must reject insufficient KR');
assert.equal(noFunds.data.ok,false,'API error response must not be marked ok');
assert.equal(noFunds.data.balance,2,'failed upgrade changed wallet');

raw.prepare("INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES('seed-credit',?,100,'admin_credit','test funding','seed-credit',?)").run(userId,now);
result=await post({action:'upgrade',upgrade:'power'});
assert.equal(result.status,200,'upgrade failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,77,'upgrade debit');
assert.equal(result.data.state.burnedKR,25,'power upgrade burn counter');

result=await post({action:'upgrade',upgrade:'regen'});
assert.equal(result.status,200,'regen upgrade failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,69,'regen upgrade must cost exactly 8 whole KR at the 2-second base');
assert.equal(result.data.state.regenSeconds,1,'regen upgrade must reach the 1-second maximum');
assert.equal(result.data.state.burnedKR,33,'regen upgrade burn counter');

result=await post({action:'upgrade',upgrade:'energy'});
assert.equal(result.status,200,'energy upgrade failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,64,'energy upgrade must cost 5 whole KR');
assert.equal(result.data.state.energyMax,1250,'energy maximum upgrade');
assert.equal(result.data.state.burnedKR,38,'energy upgrade burn counter');

result=await post({action:'boost',boostId:'x2',requestId:'boost-idempotency-001'});
assert.equal(result.status,200,'boost failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,61,'boost debit');
assert.equal(result.data.state.boostMultiplier,2,'boost activation');

result=await post({action:'refill',requestId:'refill-idempotency-001'});
assert.equal(result.status,200,'refill failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,59,'refill debit');
assert.equal(result.data.state.energy,result.data.state.energyMax,'energy refill');

raw.prepare('UPDATE kv_kr_game_state_v2 SET tap_power=5000 WHERE user_id=?').run(userId);
result=await post({action:'tap',count:1,requestId:'mining-reward-001'});
assert.equal(result.status,200,'mining tap failed: '+JSON.stringify(result.data));
assert.equal(result.data.balance,60,'10,000 points must issue one whole KR');
assert.equal(raw.prepare('SELECT daily_kr_paid FROM kv_kr_game_state_v2 WHERE user_id=?').get(userId).daily_kr_paid,2,'tap KR payout counter must advance to two');
assert.equal(Number.isInteger(result.data.balance),true,'KR balance integer');

let rejectedNegative=false;
try { raw.prepare("INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES('bad-negative',?,-999,'burn','invalid overspend','bad-negative',?)").run(userId,now); }
catch(e) { rejectedNegative=/KR_INSUFFICIENT_BALANCE/.test(String(e.message)); }
assert.equal(rejectedNegative,true,'database accepted negative balance');

let rejectedFraction=false;
try { raw.prepare("INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES('bad-fraction',?,0.5,'reward','fractional KR','bad-fraction',?)").run(userId,now); }
catch(e) { rejectedFraction=/KR_AMOUNT_MUST_BE_INTEGER/.test(String(e.message)); }
assert.equal(rejectedFraction,true,'database accepted fractional KR');

const final=await getState();
assert.equal(final.balance,60,'final shared wallet');
assert.equal(Number.isInteger(final.balance),true,'final balance integer');
assert.equal(final.state.energy,final.state.energyMax-1,'energy after one final tap');

// Energy is rejected at zero and regenerated by the server clock.
raw.prepare('UPDATE kv_kr_game_state_v2 SET energy=0,energy_updated=? WHERE user_id=?').run(now+60,userId);
const beforeEmptyTap=raw.prepare('SELECT points_total FROM kv_kr_game_state_v2 WHERE user_id=?').get(userId).points_total;
const emptyTap=await post({action:'tap',count:1,requestId:'empty-energy-tap'});
assert.equal(emptyTap.status,409,'tap must be rejected when energy is empty');
assert.equal(emptyTap.data.ok,false,'empty-energy response must be an error');
assert.equal(emptyTap.data.state.points,beforeEmptyTap,'empty-energy tap must not award points');
raw.prepare('UPDATE kv_kr_game_state_v2 SET energy=0,energy_updated=? WHERE user_id=?').run(now-10,userId);
const regenerated=await getState();
assert.ok(regenerated.state.energy>=5,'energy must regenerate from server timestamps');

// Concurrent purchases against the same wallet may not overdraw it.
raw.prepare("INSERT INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES('set-three',?,-57,'burn','concurrency test setup','set-three',?)").run(userId,now);
const [x2,x3]=await Promise.all([
  post({action:'boost',boostId:'x2',requestId:'parallel-x2'}),
  post({action:'boost',boostId:'x3',requestId:'parallel-x3'})
]);
assert.equal([x2,x3].filter(x=>x.status===200).length,1,'only one concurrent purchase should fit the 3 KR balance');
const concurrencyBalance=raw.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').get(userId).balance;
assert.equal(concurrencyBalance,0,'parallel spending must never create a negative balance');
assert.equal(Number.isInteger(concurrencyBalance),true,'parallel spending balance remains integer');

// Weekly boss rewards are claim-idempotent and only pay after the shared boss is defeated.
const activeBoss=raw.prepare('SELECT boss_id FROM kv_kr_game_boss_v1 ORDER BY starts_at DESC LIMIT 1').get().boss_id;
raw.prepare('UPDATE kv_kr_game_boss_v1 SET hp=0 WHERE boss_id=?').run(activeBoss);
raw.prepare('INSERT INTO kv_kr_game_boss_damage_v1(boss_id,user_id,damage) VALUES(?,?,10000) ON CONFLICT(boss_id,user_id) DO UPDATE SET damage=10000').run(activeBoss,userId);
const bossReward=await post({action:'bossReward'});
assert.equal(bossReward.status,200,'boss reward failed: '+JSON.stringify(bossReward.data));
assert.equal(bossReward.data.balance,5,'boss reward must credit five whole KR');
const bossRewardAgain=await post({action:'bossReward'});
assert.equal(bossRewardAgain.status,409,'boss reward must be one-time');
assert.equal(bossRewardAgain.data.balance,5,'boss reward retry must not duplicate KR');
assert.equal(Number.isInteger(bossRewardAgain.data.balance),true,'boss reward balance remains integer');
console.log('KR TAP D1 integration passed: legacy migration, session auth, tap retry after spent energy, boss damage idempotency and reward, daily reward, quests, missions, shared wallet, upgrades, boosts, refill, whole-KR mining, no-negative and integer-only database guards.');
raw.close();
