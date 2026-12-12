import { json, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from './_supply.js';

const DAY = () => new Date().toISOString().slice(0, 10);
const PETS = [
  {id:'pet-spark',name:'Искра',icon:'🐲',price:25,bonus:0.05,desc:'+5% к урону'},
  {id:'pet-fox',name:'Золотой лис',icon:'🦊',price:75,bonus:0.12,desc:'+12% к урону'},
  {id:'pet-dragon',name:'KR-дракон',icon:'🐉',price:250,bonus:0.25,desc:'+25% к урону'}
];
const GEAR = [
  {id:'gear-blade',name:'Клинок новичка',slot:'weapon',icon:'🗡️',price:20,bonus:2,desc:'+2 к базовому урону'},
  {id:'gear-edge',name:'Золотой клинок',slot:'weapon',icon:'⚔️',price:120,bonus:8,desc:'+8 к базовому урону'},
  {id:'gear-armor',name:'Броня хранителя',slot:'armor',icon:'🛡️',price:60,bonus:0.1,desc:'+100% к восстановлению энергии'},
  {id:'gear-charm',name:'Амулет удачи',slot:'charm',icon:'🔮',price:90,bonus:0.05,desc:'+5% к критическому шансу'}
];
const HEROES = [
 {id:'scout',name:'KR-разведчик',icon:'🏹',baseCost:25,dps:1,desc:'Быстрые точные атаки'},
 {id:'knight',name:'Золотой рыцарь',icon:'🛡️',baseCost:180,dps:8,desc:'Надёжный урон по врагам'},
 {id:'mage',name:'Крипто-маг',icon:'🔮',baseCost:1200,dps:45,desc:'Мощная магия арены'},
 {id:'dragon',name:'Дракон KR',icon:'🐲',baseCost:9000,dps:250,desc:'Разрушительный огонь'}
];
const TASKS = [
  { id: 'daily-100', title: 'Разогрев', desc: 'Сделай 100 нажатий сегодня', reward: 1, daily: true, taps: 100 },
  { id: 'daily-500', title: 'На волне', desc: 'Сделай 500 нажатий сегодня', reward: 2, daily: true, taps: 500 },
  { id: 'daily-1000', title: 'Майнинг-марафон', desc: 'Сделай 1 000 нажатий сегодня', reward: 3, daily: true, taps: 1000 },
  { id: 'total-1000', title: 'Первый рубеж', desc: 'Набери 1 000 нажатий всего', reward: 2, taps: 1000 },
  { id: 'total-10000', title: 'Упорство', desc: 'Набери 10 000 нажатий всего', reward: 5, taps: 10000 },
  { id: 'total-50000', title: 'Легенда KR TAP', desc: 'Набери 50 000 нажатий всего', reward: 10, taps: 50000 },
  { id: 'power-5', title: 'Сильный палец', desc: 'Прокачай силу нажатия до 5 уровня', reward: 2, powerLevel: 5 },
  { id: 'power-10', title: 'Мощь майнера', desc: 'Прокачай силу нажатия до 10 уровня', reward: 5, powerLevel: 10 },
  { id: 'stage-10', title: 'Покоритель арены', desc: 'Дойди до 10 этапа', reward: 5, stage: 10 },
  { id: 'stage-25', title: 'Неудержимый', desc: 'Дойди до 25 этапа', reward: 10, stage: 25 },
  { id: 'kills-100', title: 'Охотник', desc: 'Победи 100 врагов', reward: 5, kills: 100 },
  { id: 'boss-1', title: 'Убийца боссов', desc: 'Победи первого босса', reward: 10, bosses: 1 },
  { id: 'pet-1', title: 'Верный спутник', desc: 'Получи первого питомца', reward: 3, pets: 1 }
];

async function ensureTables(env) {
  await ensureKREconomy(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_state(
    user_id TEXT PRIMARY KEY, score INTEGER NOT NULL DEFAULT 0, energy INTEGER NOT NULL DEFAULT 1000,
    max_energy INTEGER NOT NULL DEFAULT 1000, power INTEGER NOT NULL DEFAULT 1,
    power_level INTEGER NOT NULL DEFAULT 1, energy_level INTEGER NOT NULL DEFAULT 1,
    total_taps INTEGER NOT NULL DEFAULT 0, daily_taps INTEGER NOT NULL DEFAULT 0,
    daily_points INTEGER NOT NULL DEFAULT 0, daily_mined_kr INTEGER NOT NULL DEFAULT 0,
    day TEXT NOT NULL, last_energy_at INTEGER NOT NULL, last_tap_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_claims(
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, task_id TEXT NOT NULL,
    reward INTEGER NOT NULL, created_at INTEGER NOT NULL, UNIQUE(user_id,task_id),
    FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
  )`).run();
  const columns = [["stage","INTEGER NOT NULL DEFAULT 1"],["enemy_hp","INTEGER NOT NULL DEFAULT 120"],["enemy_max_hp","INTEGER NOT NULL DEFAULT 120"],["total_kills","INTEGER NOT NULL DEFAULT 0"],["critical_level","INTEGER NOT NULL DEFAULT 0"],["boost_until","INTEGER NOT NULL DEFAULT 0"],["boost_ready_at","INTEGER NOT NULL DEFAULT 0"],["ability_ready_at","INTEGER NOT NULL DEFAULT 0"],["gold","INTEGER NOT NULL DEFAULT 0"],["last_hero_tick_at","INTEGER NOT NULL DEFAULT 0"],["boss_deadline_at","INTEGER NOT NULL DEFAULT 0"],["last_action_id","TEXT NOT NULL DEFAULT ''"]];
  for (const [name,type] of columns) { try { await env.DB.prepare(`ALTER TABLE kv_kr_game_state ADD COLUMN ${name} ${type}`).run(); } catch (_) {} }
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_profile(user_id TEXT PRIMARY KEY,level INTEGER NOT NULL DEFAULT 1,xp INTEGER NOT NULL DEFAULT 0,boss_kills INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL)`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_inventory(user_id TEXT NOT NULL,item_id TEXT NOT NULL,quantity INTEGER NOT NULL DEFAULT 1,level INTEGER NOT NULL DEFAULT 1,equipped INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,item_id))`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_one_equipped_pet BEFORE UPDATE OF equipped ON kv_kr_game_inventory
    WHEN NEW.equipped=1 AND NEW.item_id LIKE 'pet-%'
    BEGIN UPDATE kv_kr_game_inventory SET equipped=0 WHERE user_id=NEW.user_id AND item_id LIKE 'pet-%' AND item_id<>NEW.item_id; END`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS kv_kr_one_equipped_weapon BEFORE UPDATE OF equipped ON kv_kr_game_inventory
    WHEN NEW.equipped=1 AND NEW.item_id IN ('gear-blade','gear-edge')
    BEGIN UPDATE kv_kr_game_inventory SET equipped=0 WHERE user_id=NEW.user_id AND item_id IN ('gear-blade','gear-edge') AND item_id<>NEW.item_id; END`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_heroes(user_id TEXT NOT NULL,hero_id TEXT NOT NULL,level INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(user_id,hero_id))`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_game_actions(user_id TEXT NOT NULL,action_id TEXT NOT NULL,action TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(user_id,action_id))`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS kv_kr_game_actions_created ON kv_kr_game_actions(created_at)').run();
  await env.DB.prepare('UPDATE kv_kr_game_state SET last_hero_tick_at=unixepoch() WHERE last_hero_tick_at=0').run();
  await env.DB.prepare('DELETE FROM kv_kr_game_actions WHERE created_at < unixepoch()-3600').run();
  try { await env.DB.prepare('ALTER TABLE kv_kr_game_profile ADD COLUMN boss_kills INTEGER NOT NULL DEFAULT 0').run(); } catch (_) {}

}

async function getState(env, userId) {
  const now=Math.floor(Date.now()/1000),day=DAY();
  await env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_state(user_id,day,last_energy_at,last_hero_tick_at,updated_at) VALUES(?,?,?,?,?)')
    .bind(userId,day,now,now,now).run();
  let s=await env.DB.prepare('SELECT * FROM kv_kr_game_state WHERE user_id=?').bind(userId).first();
  if(s.day!==day){
    await env.DB.prepare('UPDATE kv_kr_game_state SET day=?,daily_taps=0,daily_points=0,daily_mined_kr=0,last_energy_at=?,updated_at=? WHERE user_id=?')
      .bind(day,now,now,userId).run();
  }
  const armor=await env.DB.prepare("SELECT 1 FROM kv_kr_game_inventory WHERE user_id=? AND item_id='gear-armor' AND equipped=1").bind(userId).first();
  const regenRate=armor?2:1;
  await env.DB.prepare('UPDATE kv_kr_game_state SET energy=MIN(max_energy,energy+MAX(0,?-last_energy_at)*?),last_energy_at=?,updated_at=? WHERE user_id=?')
    .bind(now,regenRate,now,now,userId).run();
  s=await env.DB.prepare('SELECT * FROM kv_kr_game_state WHERE user_id=?').bind(userId).first();

  const heroRows=await env.DB.prepare('SELECT hero_id,level FROM kv_kr_game_heroes WHERE user_id=?').bind(userId).all();
  const dps=Math.min(1e12,(heroRows.results||[]).reduce((sum,h)=>{
    const def=HEROES.find(x=>x.id===h.hero_id),level=Math.min(1000,Math.max(1,Number(h.level)||1));
    return sum+(def?Math.min(1e12,def.dps*Math.pow(1.55,level-1)):0);
  },0));
  const oldTick=Number(s.last_hero_tick_at||now);
  const elapsed=Math.min(28800,Math.max(0,now-oldTick));
  if(elapsed>0){
    let hp=Number(s.enemy_hp||120),max=Number(s.enemy_max_hp||120),stage=Math.max(1,Number(s.stage||1));
    let autoDamage=Math.min(1e15,Math.floor(dps*elapsed)),kills=0,bossKills=0,goldGain=0;
    let deadline=Number(s.boss_deadline_at||0);
    while(autoDamage>0&&kills<1000){
      if(stage%10===0){
        if(!deadline)deadline=now+30;
        if(now>=deadline){hp=max;deadline=now+30;autoDamage=0;break;}
      }else deadline=0;
      if(autoDamage<hp){hp-=autoDamage;autoDamage=0;break;}
      autoDamage-=hp;
      kills++;goldGain=Math.min(1e15,goldGain+8+Math.floor(stage*.7));
      if(stage%10===0){bossKills++;deadline=0;}
      stage++;
      max=Math.min(1e15,Math.floor(120*Math.pow(1.16,Math.min(stage-1,300))*(stage%10===0?3.5:1)));
      hp=max;
      if(stage%10===0)deadline=now+30;
    }
    const tick=await env.DB.batch([
      env.DB.prepare('UPDATE kv_kr_game_state SET stage=?,enemy_hp=?,enemy_max_hp=?,total_kills=total_kills+?,gold=MIN(1000000000000000,gold+?),last_hero_tick_at=?,boss_deadline_at=?,updated_at=? WHERE user_id=? AND last_hero_tick_at=?')
        .bind(stage,hp,max,kills,goldGain,now,deadline,now,userId,oldTick),
      env.DB.prepare('UPDATE kv_kr_game_profile SET boss_kills=boss_kills+?,xp=xp+?,updated_at=? WHERE user_id=? AND changes()>0')
        .bind(bossKills,bossKills*100,now,userId),
      ...(bossKills?[env.DB.prepare(`INSERT INTO kv_kr_game_inventory(user_id,item_id,quantity,level,equipped)
        SELECT ?,'relic-core',?,1,0 WHERE changes()>0
        ON CONFLICT(user_id,item_id) DO UPDATE SET quantity=quantity+excluded.quantity`).bind(userId,bossKills)]:[])
    ]);
    if(tick?.[0]?.meta?.changes){
      await env.DB.prepare('UPDATE kv_kr_game_profile SET level=1+CAST(xp/100 AS INTEGER) WHERE user_id=?').bind(userId).run();
    }
  }
  return await env.DB.prepare('SELECT * FROM kv_kr_game_state WHERE user_id=?').bind(userId).first();
}

async function payload(env,userId) {
  const s = await getState(env,userId);
  const bal = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(userId).first();
  const claims = await env.DB.prepare('SELECT task_id FROM kv_kr_game_claims WHERE user_id=?').bind(userId).all();
  await env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_profile(user_id,updated_at) VALUES(?,?)').bind(userId,Math.floor(Date.now()/1000)).run();
  const profile = await env.DB.prepare('SELECT level,xp,boss_kills FROM kv_kr_game_profile WHERE user_id=?').bind(userId).first();
  const inv = await env.DB.prepare('SELECT item_id AS id,quantity,level,equipped FROM kv_kr_game_inventory WHERE user_id=?').bind(userId).all();
  const inventory = inv.results||[];
  const heroRows=await env.DB.prepare('SELECT hero_id,level FROM kv_kr_game_heroes WHERE user_id=?').bind(userId).all();
  const heroes=HEROES.map(x=>{const owned=(heroRows.results||[]).find(h=>h.hero_id===x.id);const level=Math.min(1000,Number(owned?.level||0));return {...x,level,dps:level?Math.min(1e12,Math.floor(x.dps*Math.pow(1.55,Math.min(level-1,300)))):x.dps,cost:Math.min(1e15,Math.floor(x.baseCost*Math.pow(1.32,Math.min(level,300))))}});
  const totalDps=heroes.reduce((n,x)=>n+(x.level?x.dps:0),0);
  const pets = PETS.map(x=>({...x,owned:inventory.some(i=>i.id===x.id),equipped:!!inventory.find(i=>i.id===x.id)?.equipped}));
  const gear = GEAR.map(x=>({...x,owned:inventory.some(i=>i.id===x.id),level:Number(inventory.find(i=>i.id===x.id)?.level||0),equipped:!!inventory.find(i=>i.id===x.id)?.equipped}));
  const equippedPet = pets.find(x=>x.equipped)||null;
  const equippedGear = gear.filter(x=>x.equipped);
  const petBonus = equippedPet?.bonus||0;
  const gearDamage = equippedGear.filter(x=>x.slot==='weapon').reduce((n,x)=>n+x.bonus*Number(inventory.find(i=>i.id===x.id)?.level||1),0);
  const armorBonus = equippedGear.filter(x=>x.slot==='armor').reduce((n,x)=>n+x.bonus,0);
  const charmBonus = equippedGear.filter(x=>x.slot==='charm').reduce((n,x)=>n+x.bonus,0);
  const claimed = new Set((claims.results||[]).map(x=>x.task_id));
  const tasks = TASKS.map(t => {
    const id = t.daily ? t.id + ':' + s.day : t.id;
    const done = t.taps ? (t.daily ? Number(s.daily_taps) : Number(s.total_taps)) >= t.taps : t.powerLevel ? Number(s.power_level)>=t.powerLevel : t.stage ? Number(s.stage)>=t.stage : t.kills ? Number(s.total_kills)>=t.kills : t.bosses ? Number(profile?.boss_kills||0)>=t.bosses : t.pets ? inventory.filter(i=>i.item_id.startsWith('pet-')).length>=t.pets : false;
    return { ...t, id, claimed: claimed.has(id), available: done && !claimed.has(id) };
  });
  return { ok:true, balance:Number(bal?.balance||0), game:{
    score:Number(s.score),energy:Number(s.energy),maxEnergy:Number(s.max_energy),power:Number(s.power),
    powerLevel:Number(s.power_level),energyLevel:Number(s.energy_level),totalTaps:Number(s.total_taps),
    dailyTaps:Number(s.daily_taps),dailyMinedKR:Number(s.daily_mined_kr),dailyMiningLimit:5,
    pointsPerKR:10000,pointsToNextKR:Math.max(0,10000-Number(s.daily_points)%10000),
    dailyMiningPoints:Number(s.daily_points),gold:Number(s.gold||0),heroes,totalDps,bossDeadlineAt:Number(s.boss_deadline_at||0),tasks,profile:{level:Number(profile?.level||1),xp:Number(profile?.xp||0),xpNext:(Number(profile?.level||1))*100},bossKills:Number(profile?.boss_kills||0),relicCores:Number(inventory.find(i=>i.id==='relic-core')?.quantity||0),pets,gear,equippedPet:equippedPet?.id||null,gearDamage,armorBonus,charmBonus,abilityReadyAt:Number(s.ability_ready_at||0),stage:Number(s.stage||1),enemyHP:Number(s.enemy_hp||120),enemyMaxHP:Number(s.enemy_max_hp||120),totalKills:Number(s.total_kills||0),criticalLevel:Number(s.critical_level||0),boostUntil:Number(s.boost_until||0),boostReadyAt:Number(s.boost_ready_at||0),serverNow:Math.floor(Date.now()/1000)
  }};
}

export async function onRequestGet({request,env}) {
  try {
    if(!env.DB) return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env); if(!user) return json({ok:false,error:'Войди в личный кабинет, чтобы играть.'},401);
    await ensureTables(env);
    await env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_profile(user_id,updated_at) VALUES(?,?)').bind(user.id,Math.floor(Date.now()/1000)).run();
    return json(await payload(env,user.id));
  } catch(e) { return json({ok:false,error:String(e?.message||'Не удалось загрузить игру.')},500); }
}

export async function onRequestPost({request,env}) {
  try {
    if(!env.DB) return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env); if(!user) return json({ok:false,error:'Необходима авторизация.'},401);
    const body=await request.json().catch(()=>({})), action=String(body.action||'');
    await ensureTables(env);
    await env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_profile(user_id,updated_at) VALUES(?,?)').bind(user.id,Math.floor(Date.now()/1000)).run();
    const s=await getState(env,user.id), now=Math.floor(Date.now()/1000), day=DAY();
    if(action==='tap') {
      const count=Math.max(1,Math.min(20,Math.floor(Number(body.count)||1)));
      const nowMs=Date.now();
      const actionId=String(body.actionId||crypto.randomUUID()).slice(0,100);
      const duplicate=await env.DB.prepare('SELECT 1 FROM kv_kr_game_actions WHERE user_id=? AND action_id=?').bind(user.id,actionId).first();
      if(duplicate) return json(await payload(env,user.id));
      const elapsed=Math.max(0,(nowMs-Number(s.last_tap_at||0))/1000);
      if(Number(s.last_tap_at||0) && count>Math.max(15,Math.ceil(elapsed*18)+5)) return json({ok:false,error:'Слишком быстрые нажатия. Попробуй ещё раз.'},429);
      const accepted=Math.min(count,Number(s.energy));
      if(!accepted) return json({ok:false,error:'Энергия закончилась. Она восстановится автоматически.'},409);
      const boostActive=Number(s.boost_until||0)>now;
      const equippedRows=await env.DB.prepare('SELECT item_id,level FROM kv_kr_game_inventory WHERE user_id=? AND equipped=1').bind(user.id).all();
      const equipped=(equippedRows.results||[]);
      const petItem=PETS.find(x=>equipped.some(i=>i.item_id===x.id));
      const weapon=GEAR.find(x=>x.slot==='weapon'&&equipped.some(i=>i.item_id===x.id));
      const charm=GEAR.find(x=>x.slot==='charm'&&equipped.some(i=>i.item_id===x.id));
      const weaponLevel=weapon?Number(equipped.find(i=>i.item_id===weapon.id).level||1):0;
      const petBonus=petItem?petItem.bonus:0, gearDamage=weapon?weapon.bonus*weaponLevel:0;
      const critChance=Math.min(.5,Number(s.critical_level||0)*.03+(charm?charm.bonus:0));
      const baseDamage=accepted*(Number(s.power)+gearDamage)*(boostActive?3:1);
      const critical=Math.random()<critChance;
      const damage=Math.max(1,Math.floor(baseDamage*(1+petBonus)*(critical?2:1)));
      let remainingDamage=damage,stage=Number(s.stage||1),enemyHP=Number(s.enemy_hp||120),enemyMaxHP=Number(s.enemy_max_hp||120),kills=0,bossKills=0,goldGain=0;
      let bossDeadline=Number(s.boss_deadline_at||0);
      if(stage%10===0){
        if(!bossDeadline||bossDeadline<=now){enemyHP=enemyMaxHP;bossDeadline=now+30;}
      } else bossDeadline=0;
      while(remainingDamage>=enemyHP&&kills<25){
        remainingDamage-=enemyHP;kills++;goldGain=Math.min(1e15,goldGain+8+Math.floor(stage*.7));if(stage%10===0)bossKills++;
        stage++;enemyMaxHP=Math.min(1e15,Math.floor(120*Math.pow(1.16,Math.min(stage-1,300))*(stage%10===0?3.5:1)));enemyHP=enemyMaxHP;
        bossDeadline=stage%10===0?now+30:0;
      }
      enemyHP=Math.max(1,enemyHP-remainingDamage);
      const earnedPoints=accepted*Number(s.power);
      const newDailyPoints=Math.min(50000,Number(s.daily_points)+earnedPoints);
      const targetKR=Math.min(5,Math.floor(newDailyPoints/10000));
      const rewardKR=Math.max(0,targetKR-Number(s.daily_mined_kr));
      const newEnergy=Number(s.energy)-accepted;
      const ref=rewardKR ? 'kr-game-mine:'+user.id+':'+day+':'+targetKR : null;
      const statements=[
        env.DB.prepare('INSERT OR IGNORE INTO kv_kr_game_actions(user_id,action_id,action,created_at) VALUES(?,?,?,?)').bind(user.id,actionId,'tap',now),
        env.DB.prepare(`UPDATE kv_kr_game_state SET score=MIN(9000000000000000,score+?),energy=?,total_taps=MIN(9000000000000000,total_taps+?),daily_taps=MIN(9000000000000000,daily_taps+?),daily_points=?,daily_mined_kr=?,stage=?,enemy_hp=?,enemy_max_hp=?,total_kills=total_kills+?,gold=MIN(1000000000000000,gold+?),boss_deadline_at=?,last_energy_at=?,last_tap_at=?,last_action_id=?,updated_at=? WHERE user_id=? AND energy>=? AND last_tap_at=? AND changes()>0`)
          .bind(earnedPoints,newEnergy,accepted,accepted,newDailyPoints,targetKR,stage,enemyHP,enemyMaxHP,kills,goldGain,bossDeadline,now,nowMs,actionId,now,user.id,accepted,Number(s.last_tap_at||0))
      ];
      if(rewardKR) statements.push(env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
        SELECT ?,?,?, 'reward',?,?,? WHERE changes()>0 AND EXISTS(SELECT 1 FROM kv_kr_game_state WHERE user_id=? AND daily_mined_kr=? AND day=?)`)
        .bind(crypto.randomUUID(),user.id,rewardKR,'Майнинг KR TAP за '+newDailyPoints.toLocaleString('ru-RU')+' игровых очков',ref,now,user.id,targetKR,day));
      statements.push(env.DB.prepare('UPDATE kv_kr_game_profile SET xp=MIN(9000000000000000,xp+?),boss_kills=MIN(9000000000000000,boss_kills+?),updated_at=? WHERE user_id=? AND EXISTS(SELECT 1 FROM kv_kr_game_state WHERE user_id=? AND last_action_id=?)')
        .bind(accepted+kills*20+bossKills*100,bossKills,now,user.id,user.id,actionId));
      if(bossKills) statements.push(env.DB.prepare(`INSERT INTO kv_kr_game_inventory(user_id,item_id,quantity,level,equipped)
        SELECT ?,'relic-core',?,1,0 WHERE EXISTS(SELECT 1 FROM kv_kr_game_state WHERE user_id=? AND last_action_id=?)
        ON CONFLICT(user_id,item_id) DO UPDATE SET quantity=quantity+excluded.quantity`).bind(user.id,bossKills,user.id,actionId));
      const results=await env.DB.batch(statements);
      if(!results?.[1]?.meta?.changes) return json({ok:false,error:'Тап не был сохранён. Обнови игру и попробуй снова.'},409);
      await env.DB.prepare('UPDATE kv_kr_game_profile SET level=1+CAST(xp/100 AS INTEGER) WHERE user_id=?').bind(user.id).run();
      return json({...(await payload(env,user.id)),accepted,earnedPoints,rewardKR,damage,critical,kills,stage,message:rewardKR?'KR зачислены на баланс!':'Удар засчитан.'});
    }
    if(action==='claim') {
      const taskId=String(body.taskId||'');
      const task=TASKS.find(t=>t.id===taskId.split(':')[0]);
      if(!task) return json({ok:false,error:'Задание не найдено.'},404);
      const claimId=task.daily ? task.id+':'+day : task.id;
      const invNow=await env.DB.prepare('SELECT item_id FROM kv_kr_game_inventory WHERE user_id=?').bind(user.id).all();
      const profNow=await env.DB.prepare('SELECT boss_kills FROM kv_kr_game_profile WHERE user_id=?').bind(user.id).first();
      const ready=task.taps ? (task.daily?Number(s.daily_taps):Number(s.total_taps))>=task.taps : task.powerLevel?Number(s.power_level)>=task.powerLevel:task.stage?Number(s.stage)>=task.stage:task.kills?Number(s.total_kills)>=task.kills:task.bosses?Number(profNow?.boss_kills||0)>=task.bosses:task.pets?(invNow.results||[]).filter(x=>x.item_id.startsWith('pet-')).length>=task.pets:false;
      if(!ready) return json({ok:false,error:'Задание ещё не выполнено.'},409);
      const results=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_claims(id,user_id,task_id,reward,created_at)
          SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM kv_kr_game_claims WHERE user_id=? AND task_id=?)`)
          .bind(crypto.randomUUID(),user.id,claimId,task.reward,now,user.id,claimId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT ?,?,?, 'reward',?,?,? WHERE changes()>0`)
          .bind(crypto.randomUUID(),user.id,task.reward,'Награда за задание KR TAP: '+task.title,'kr-game-task:'+user.id+':'+claimId,now)
      ]);
      const claimed=!!results?.[0]?.meta?.changes;
      return json({...(await payload(env,user.id)),claimed,rewardKR:claimed?task.reward:0,message:claimed?'Награда зачислена на баланс!':'Это задание уже получено.'});
    }
    if(action==='hire_hero'||action==='upgrade_hero') {
      const hero=HEROES.find(x=>x.id===String(body.heroId||''));if(!hero)return json({ok:false,error:'Герой не найден.'},404);
      const owned=await env.DB.prepare('SELECT level FROM kv_kr_game_heroes WHERE user_id=? AND hero_id=?').bind(user.id,hero.id).first();
      if(action==='hire_hero'&&owned)return json({ok:false,error:'Этот герой уже в команде.'},409);
      if(action==='upgrade_hero'&&!owned)return json({ok:false,error:'Сначала найми героя.'},409);
      if(action==='upgrade_hero'&&Number(owned?.level||0)>=1000)return json({ok:false,error:'Достигнут максимальный уровень героя.'},409);
      const level=Math.min(1000,Number(owned?.level||0)),cost=Math.min(1e15,Math.floor(hero.baseCost*Math.pow(1.32,Math.min(level,300))));
      const guard=action==='hire_hero'
        ? 'AND NOT EXISTS(SELECT 1 FROM kv_kr_game_heroes WHERE user_id=? AND hero_id=?)'
        : 'AND EXISTS(SELECT 1 FROM kv_kr_game_heroes WHERE user_id=? AND hero_id=? AND level=?)';
      const binds=action==='hire_hero'?[user.id,hero.id]:[user.id,hero.id,level];
      const result=await env.DB.batch([
        env.DB.prepare('UPDATE kv_kr_game_state SET gold=gold-?,updated_at=? WHERE user_id=? AND gold>=? '+guard)
          .bind(cost,now,user.id,cost,...binds),
        env.DB.prepare('INSERT INTO kv_kr_game_heroes(user_id,hero_id,level) SELECT ?,?,1 WHERE changes()>0 ON CONFLICT(user_id,hero_id) DO UPDATE SET level=level+1')
          .bind(user.id,hero.id)
      ]);
      if(!result?.[0]?.meta?.changes||!result?.[1]?.meta?.changes)return json({ok:false,error:'Не удалось нанять или улучшить героя: проверь золото и повтори.'},409);
      return json(await payload(env,user.id));
    }
    if(action==='ability') {
      if(Number(s.ability_ready_at||0)>now) return json({ok:false,error:'Способность ещё перезаряжается.'},409);
      const inv=await env.DB.prepare('SELECT item_id,level FROM kv_kr_game_inventory WHERE user_id=? AND equipped=1').bind(user.id).all();
      const equipped=(inv.results||[]), pet=PETS.find(x=>equipped.some(i=>i.item_id===x.id)), weapon=GEAR.find(x=>x.slot==='weapon'&&equipped.some(i=>i.item_id===x.id));
      const weaponLevel=weapon?Number(equipped.find(i=>i.item_id===weapon.id).level||1):0;
      const bonus=pet?1+pet.bonus:1, gearDamage=weapon?weapon.bonus*weaponLevel:0;
      const damage=Math.max(1,Math.floor((Number(s.power)+gearDamage)*20*bonus));
      let hp=Number(s.enemy_hp),stage=Number(s.stage),max=Number(s.enemy_max_hp),kills=0,rest=damage,goldGain=0;
      let bossDeadline=Number(s.boss_deadline_at||0);
      if(stage%10===0&&(!bossDeadline||bossDeadline<=now)){hp=max;bossDeadline=now+30;}
      while(rest>=hp&&kills<25){
        rest-=hp;kills++;goldGain=Math.min(1e15,goldGain+8+Math.floor(stage*.7));stage++;
        max=Math.min(1e15,Math.floor(120*Math.pow(1.16,Math.min(stage-1,300))*(stage%10===0?3.5:1)));hp=max;
        bossDeadline=stage%10===0?now+30:0;
      }
      hp=Math.max(1,hp-rest);
      const abilityBossKills=(()=>{let n=0,st=Number(s.stage);for(let i=0;i<kills;i++){if((st+i)%10===0)n++;}return n;})();
      const abilityResults=await env.DB.batch([
        env.DB.prepare('UPDATE kv_kr_game_state SET enemy_hp=?,enemy_max_hp=?,stage=?,total_kills=total_kills+?,gold=MIN(1000000000000000,gold+?),boss_deadline_at=?,ability_ready_at=?,updated_at=? WHERE user_id=? AND ability_ready_at<=? AND stage=? AND enemy_hp=? AND boss_deadline_at=?')
          .bind(hp,max,stage,kills,goldGain,bossDeadline,now+180,now,user.id,now,Number(s.stage),Number(s.enemy_hp),Number(s.boss_deadline_at||0)),
        env.DB.prepare('UPDATE kv_kr_game_profile SET xp=xp+?,boss_kills=boss_kills+?,updated_at=? WHERE user_id=? AND changes()>0')
          .bind(kills*20+10+abilityBossKills*100,abilityBossKills,now,user.id),
        ...(abilityBossKills?[env.DB.prepare(`INSERT INTO kv_kr_game_inventory(user_id,item_id,quantity,level,equipped)
          SELECT ?,'relic-core',?,1,0 WHERE changes()>0
          ON CONFLICT(user_id,item_id) DO UPDATE SET quantity=quantity+excluded.quantity`).bind(user.id,abilityBossKills)]:[])
      ]);
      if(!abilityResults?.[0]?.meta?.changes)return json({ok:false,error:'Способность уже использована или состояние арены обновилось. Повтори.'},409);
      await env.DB.prepare('UPDATE kv_kr_game_profile SET level=1+CAST(xp/100 AS INTEGER) WHERE user_id=?').bind(user.id).run();
      return json({...(await payload(env,user.id)),abilityDamage:damage,kills,stage});
    }
    if(action==='equip') {
      const itemId=String(body.itemId||''), item=[...PETS,...GEAR].find(x=>x.id===itemId);
      if(!item) return json({ok:false,error:'Предмет не найден.'},404);
      const owned=await env.DB.prepare('SELECT 1 FROM kv_kr_game_inventory WHERE user_id=? AND item_id=?').bind(user.id,itemId).first();
      if(!owned) return json({ok:false,error:'Сначала получи этот предмет в магазине.'},409);
      const slot=itemId.startsWith('pet-')?'pet':item.slot;
      const slotIds=itemId.startsWith('pet-')?PETS.map(x=>x.id):GEAR.filter(x=>x.slot===item.slot).map(x=>x.id);
      const marks=slotIds.map(()=>'?').join(',');
      await env.DB.batch([
        env.DB.prepare('UPDATE kv_kr_game_inventory SET equipped=0 WHERE user_id=? AND item_id IN ('+marks+')').bind(user.id,...slotIds),
        env.DB.prepare('UPDATE kv_kr_game_inventory SET equipped=1 WHERE user_id=? AND item_id=?').bind(user.id,itemId)
      ]);
      return json(await payload(env,user.id));
    }
    if(action==='purchase_item') {
      const itemId=String(body.itemId||''), item=[...PETS,...GEAR].find(x=>x.id===itemId);
      if(!item) return json({ok:false,error:'Предмет не найден.'},404);
      const ref='kr-game-item:'+user.id+':'+itemId;
      const result=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT ?,?,-?,'game_purchase',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?
          AND NOT EXISTS(SELECT 1 FROM kv_kr_game_inventory WHERE user_id=? AND item_id=?)`)
          .bind(crypto.randomUUID(),user.id,item.price,'Покупка в KR TAP: '+item.name,ref,now,user.id,item.price,user.id,itemId),
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_game_inventory(user_id,item_id,quantity,level,equipped)
          SELECT ?,?,1,1,0 WHERE changes()>0 AND EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`).bind(user.id,itemId,ref)
      ]);
      if(!result?.[0]?.meta?.changes||!result?.[1]?.meta?.changes) return json({ok:false,error:'Недостаточно KR или предмет уже приобретён.'},409);
      return json({...await payload(env,user.id),purchased:itemId,spentKR:item.price});
    }
    if(action==='upgrade_item') {
      const itemId=String(body.itemId||''), item=GEAR.find(x=>x.id===itemId);
      if(!item) return json({ok:false,error:'Улучшение экипировки недоступно.'},404);
      const owned=await env.DB.prepare('SELECT level FROM kv_kr_game_inventory WHERE user_id=? AND item_id=?').bind(user.id,itemId).first();
      if(!owned) return json({ok:false,error:'Предмет ещё не куплен.'},409);
      const cost=Math.min(500,10+Number(owned.level)*15), next=Number(owned.level)+1, coreCost=next%3===0?1:0;
      const ref='kr-game-gear-up:'+user.id+':'+itemId+':'+next;
      const coreRow=coreCost?await env.DB.prepare("SELECT quantity FROM kv_kr_game_inventory WHERE user_id=? AND item_id='relic-core'").bind(user.id).first():null;
      if(coreCost&&Number(coreRow?.quantity||0)<coreCost) return json({ok:false,error:'Для этого уровня нужен 1 реликтовый осколок с босса.'},409);
      const statements=[
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT ?,?,-?,'game_purchase',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?
          AND EXISTS(SELECT 1 FROM kv_kr_game_inventory WHERE user_id=? AND item_id=? AND level=?)
          AND (?=0 OR EXISTS(SELECT 1 FROM kv_kr_game_inventory WHERE user_id=? AND item_id='relic-core' AND quantity>=?))`)
          .bind(crypto.randomUUID(),user.id,cost,'Улучшение экипировки: '+item.name,ref,now,user.id,cost,user.id,itemId,Number(owned.level),coreCost,user.id,coreCost)
      ];
      if(coreCost) statements.push(env.DB.prepare("UPDATE kv_kr_game_inventory SET quantity=quantity-1 WHERE user_id=? AND item_id='relic-core' AND quantity>=1 AND changes()>0").bind(user.id));
      statements.push(env.DB.prepare('UPDATE kv_kr_game_inventory SET level=level+1 WHERE user_id=? AND item_id=? AND level=? AND changes()>0')
        .bind(user.id,itemId,Number(owned.level)));
      const result=await env.DB.batch(statements);
      if(!result?.[0]?.meta?.changes||!result?.[result.length-1]?.meta?.changes)return json({ok:false,error:'Не удалось улучшить предмет: проверь баланс и реликтовые осколки.'},409);
      return json({...await payload(env,user.id),spentKR:cost});
    }
    if(action==='boost') {
      if(Number(s.boost_ready_at||0)>now) return json({ok:false,error:'Буст ещё перезаряжается.'},409);
      const boostResult=await env.DB.prepare('UPDATE kv_kr_game_state SET boost_until=?,boost_ready_at=?,updated_at=? WHERE user_id=? AND boost_ready_at<=?').bind(now+30,now+300,now,user.id,now).run();
      if(!boostResult.meta?.changes)return json({ok:false,error:'Буст уже активирован в другом запросе.'},409);
      return json({...(await payload(env,user.id)),boostActivated:true});
    }
    if(action==='buy') {
      const item=String(body.item||'');
      if(!['power','energy','critical'].includes(item)) return json({ok:false,error:'Улучшение не найдено.'},404);
      const level=item==='power'?Number(s.power_level):item==='energy'?Number(s.energy_level):Number(s.critical_level||0);
      const levelCap=item==='power'?1000000000:item==='energy'?3997:16;
      if(level>=levelCap)return json({ok:false,error:'Это улучшение уже достигло максимального уровня.'},409);
      const cost=item==='power'?Math.min(500,5+Math.floor(level*2)):item==='energy'?Math.min(500,3+Math.floor(level*2)):Math.min(500,12+level*8);
      const nextPower=item==='power'?Number(s.power)+1:Number(s.power);
      const nextMax=item==='energy'?Number(s.max_energy)+250:Number(s.max_energy);
      const txRef='kr-game-shop:'+user.id+':'+item+':'+(level+1);
      const updateSql=item==='power'
        ? 'UPDATE kv_kr_game_state SET power=MIN(1000000000,power+1),power_level=MIN(1000000000,power_level+1),updated_at=? WHERE user_id=? AND power_level=? AND power_level<1000000000 AND changes()>0'
        : item==='energy'
          ? 'UPDATE kv_kr_game_state SET max_energy=MIN(1000000,max_energy+250),energy=MIN(1000000,energy+250),energy_level=energy_level+1,updated_at=? WHERE user_id=? AND energy_level=? AND max_energy<1000000 AND changes()>0'
          : 'UPDATE kv_kr_game_state SET critical_level=MIN(16,critical_level+1),updated_at=? WHERE user_id=? AND critical_level=? AND critical_level<16 AND changes()>0';
      const result=await env.DB.batch([
        env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at)
          SELECT ?,?,-?,'game_purchase',?,?,? WHERE (SELECT COALESCE(SUM(amount),0) FROM kv_kr_transactions WHERE user_id=?)>=?
          AND NOT EXISTS(SELECT 1 FROM kv_kr_transactions WHERE reference_id=?)`)
          .bind(crypto.randomUUID(),user.id,cost,'Улучшение KR TAP: '+(item==='power'?'сила удара':item==='energy'?'запас энергии':'критический удар'),txRef,now,user.id,cost,txRef),
        env.DB.prepare(updateSql).bind(now,user.id,level)
      ]);
      if(!result?.[0]?.meta?.changes||!result?.[1]?.meta?.changes) return json({ok:false,error:'Недостаточно KR или улучшение уже куплено.',insufficientBalance:true},409);
      return json({...(await payload(env,user.id)),spentKR:cost,message:'Улучшение куплено!'});
    }
    return json({ok:false,error:'Неизвестное действие.'},400);
  } catch(e) { return json({ok:false,error:String(e?.message||'Ошибка игры KR TAP.')},500); }
}
