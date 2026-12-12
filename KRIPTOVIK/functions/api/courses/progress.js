import { json, readJson, currentUser } from '../auth/_utils.js';
import { ensureKREconomy } from '../kr/_supply.js';

async function ensureProgressTable(env) {
  await ensureKREconomy(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS kv_course_progress (
      user_id TEXT NOT NULL, course_id TEXT NOT NULL,
      progress_json TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, course_id),
      FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS kv_course_test_passes (
      user_id TEXT NOT NULL, course_id TEXT NOT NULL,
      score INTEGER NOT NULL, verified_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, course_id),
      FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
    )
  `).run();
}

const STATUS_RANK = {'Новичок':0,'Ученик':1,'Мастер':2,'Трейдер':3,'Аналитик':4};
const COURSE_GROUPS = {
  crypto:['crypto-basics','crypto-everyday','walt-wallet','crypto-market','crypto-wallets'],
  markets:['forex-basics','forex-mt5','gold-basics','gold-tuda-suda'],
  algo:['algo-basics','algo-mt5','algo-strategies','algo-testing','algo-multibot']
};
async function syncLearningRewards(env,userId,courseId,progress) {
  const stageCount=COURSE_STAGE_COUNTS[courseId]||0;
  const lessonsDone=stageCount>1&&Array.from({length:stageCount-1},(_,i)=>progress[i+'-0']===true).every(Boolean);
  const testPassed=progress[(stageCount-1)+'-0']===true;
  if(!lessonsDone||!testPassed)return {unlocked:false,status:null};
  const row=await env.DB.prepare('SELECT status,achievements_json FROM kv_users WHERE id=? LIMIT 1').bind(userId).first();
  if(!row)return {unlocked:false,status:null};
  let achievements=[];
  try{const parsed=JSON.parse(row.achievements_json||'[]');if(Array.isArray(parsed))achievements=parsed.filter(x=>typeof x==='string');}catch{}
  const achievementId='course:'+courseId;
  if(!achievements.includes(achievementId))achievements.push(achievementId);
  if(courseId==='intro-trading'&&!achievements.includes('first-step'))achievements.push('first-step');
  const completedCourses=achievements.filter(x=>x.startsWith('course:')).map(x=>x.slice(7));
  const uniqueCourses=[...new Set(completedCourses)];
  const hasCrypto=uniqueCourses.some(x=>COURSE_GROUPS.crypto.includes(x));
  const hasMarkets=uniqueCourses.some(x=>COURSE_GROUPS.markets.includes(x));
  let target='Новичок';
  if(uniqueCourses.includes('intro-trading'))target='Ученик';
  if(uniqueCourses.length>=5)target='Мастер';
  if(uniqueCourses.length>=10&&hasCrypto&&hasMarkets)target='Трейдер';
  if(uniqueCourses.length>=15&&[...COURSE_GROUPS.crypto,...COURSE_GROUPS.markets,...COURSE_GROUPS.algo].every(x=>uniqueCourses.includes(x)))target='Аналитик';
  const oldStatus=String(row.status||'Новичок');
  const status=(STATUS_RANK[oldStatus]??0)>(STATUS_RANK[target]??0)?oldStatus:target;
  await env.DB.prepare('UPDATE kv_users SET status=?,achievements_json=? WHERE id=?').bind(status,JSON.stringify([...new Set(achievements)]),userId).run();
  return {unlocked:true,achievementId,status,completedCourses:uniqueCourses.length};
}

const COURSE_REWARDS = {"intro-trading":50,"crypto-basics":100,"crypto-everyday":80,"walt-wallet":150,"crypto-market":150,"crypto-wallets":100,"forex-basics":150,"forex-mt5":120,"gold-basics":200,"gold-tuda-suda":300,"algo-basics":100,"algo-mt5":120,"algo-strategies":150,"algo-testing":120,"algo-multibot":500};
const COURSE_TITLES = {"intro-trading":"Вводное обучение","crypto-basics":"Криптобаза","crypto-everyday":"Плати криптой","walt-wallet":"WALT — Криптопортфель и возможности кошелька","crypto-market":"Как работает крипторынок","crypto-wallets":"Кошельки и безопасность","forex-basics":"Форекс с нуля","forex-mt5":"Форекс в MT5","gold-basics":"Золото: основы торговли","gold-tuda-suda":"Туда-сюда","algo-basics":"Основы алготрейдинга","algo-mt5":"Советники в MT5","algo-strategies":"Стратегии и настройки роботов","algo-testing":"Тестирование роботов в MT5","algo-multibot":"MULTIBOT — флагман KRIPTOVIK"};
const COURSE_TEST_ANSWERS = {
  "intro-trading":[1,2,0,3,1,2,0,3,2,1],
  "crypto-basics":[0,1,2,0,1,2,1,2,1,1],
  "crypto-everyday":[1,1,2,1,1,1,1,2,1,3],
  "walt-wallet":[0,1,2,1,0,2,1,2,0,2],
  "crypto-market":[0,1,0,0,1,1,0,1,1,1],
  "crypto-wallets":[0,1,2,1,0,1,1,0,2,1],
  "forex-basics":[0,0,1,0,0,0,0,0,0,1],
  "forex-mt5":[0,0,0,0,0,0,0,0,0,0],
  "gold-basics":[0,0,1,0,0,0,0,0,0,1],
  "gold-tuda-suda":[0,0,1,0,0,0,0,0,0,0],
  "algo-basics":[0,1,0,2,0,0,0,0,0,1],
  "algo-mt5":[0,0,0,0,0,0,0,0,1,1],
  "algo-strategies":[0,0,0,0,0,0,1,0,0,1],
  "algo-testing":[0,0,1,0,0,0,0,0,0,0],
  "algo-multibot":[0,0,0,0,0,0,0,0,1,0]
};
function validateCourseQuiz(courseId, answers) {
  const expected = COURSE_TEST_ANSWERS[courseId];
  if (!expected || !Array.isArray(answers) || answers.length !== expected.length) return 0;
  let score = 0;
  for (let i = 0; i < expected.length; i++) {
    const answer = answers[i];
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) return 0;
    if (answer === expected[i]) score++;
  }
  return score;
}
const COURSE_STAGE_COUNTS = {'intro-trading':7,'crypto-everyday':5,'walt-wallet':6,'crypto-basics':6,'crypto-market':6,'crypto-wallets':6,'forex-basics':6,'forex-mt5':6,'gold-basics':6,'gold-tuda-suda':6,'algo-basics':6,'algo-mt5':6,'algo-strategies':6,'algo-testing':6,'algo-multibot':6};
function requestedCourseId(request) { const id = new URL(request.url).searchParams.get('courseId') || 'intro-trading'; return Object.prototype.hasOwnProperty.call(COURSE_REWARDS,id) ? id : null; }
const PAID_COURSES = new Set(["walt-wallet","crypto-market","crypto-wallets","forex-basics","forex-mt5","gold-basics","gold-tuda-suda","algo-mt5","algo-strategies","algo-testing","algo-multibot"]);
async function hasCourseAccess(env,userId,courseId) {
  if (!PAID_COURSES.has(courseId)) return true;
  const grant = await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type='course' AND item_id=? AND status='active' LIMIT 1").bind(userId,courseId).first();
  return !!grant;
}

export async function onRequestGet({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Войдите в аккаунт.' }, 401);
    const courseId = requestedCourseId(request);
    if (!courseId) return json({ ok: false, error: 'Неизвестный курс.' }, 400);
    if (!(await hasCourseAccess(env,user.id,courseId))) return json({ ok:false,error:'Сначала приобрети курс или получи доступ от владельца.',paymentRequired:true },403);
    await ensureProgressTable(env);
    const row = await env.DB.prepare('SELECT progress_json FROM kv_course_progress WHERE user_id = ? AND course_id = ? LIMIT 1').bind(user.id, courseId).first();
    let progress = {};
    try { progress = JSON.parse(row?.progress_json || '{}'); } catch {}
    return json({ ok: true, progress });
  } catch (error) {
    return json({ ok: false, error: String(error?.message || 'Не удалось загрузить прогресс.') }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: 'База D1 не подключена.' }, 503);
    const user = await currentUser(request, env);
    if (!user) return json({ ok: false, error: 'Войдите в аккаунт.' }, 401);
    const body = await readJson(request);
    const courseId = Object.prototype.hasOwnProperty.call(COURSE_REWARDS,String(body.courseId || 'intro-trading')) ? String(body.courseId || 'intro-trading') : null;
    if (!courseId) return json({ ok: false, error: 'Неизвестный курс.' }, 400);
    if (!(await hasCourseAccess(env,user.id,courseId))) return json({ ok:false,error:'Сначала приобрети курс или получи доступ от владельца.',paymentRequired:true },403);
    if (!body.progress || typeof body.progress !== 'object' || Array.isArray(body.progress)) return json({ ok: false, error: 'Некорректный прогресс.' }, 400);
    await ensureProgressTable(env);
    const stageCount = COURSE_STAGE_COUNTS[courseId];
    const testIndex = stageCount - 1;
    const testKey = testIndex + '-0';
    const hasTestFlag = body.progress[testKey] === true;
    const existingPass = await env.DB.prepare('SELECT score FROM kv_course_test_passes WHERE user_id=? AND course_id=? LIMIT 1').bind(user.id,courseId).first();
    const submittedScore = hasTestFlag ? validateCourseQuiz(courseId, body.quizAnswers) : 0;
    if (hasTestFlag && !existingPass && submittedScore < 8) {
      return json({ ok:false, error:'Сервер не подтвердил итоговый тест. Ответь на вопросы ещё раз.', quizVerificationFailed:true },403);
    }
    if (hasTestFlag && submittedScore >= 8) {
      await env.DB.prepare('INSERT OR IGNORE INTO kv_course_test_passes(user_id,course_id,score,verified_at) VALUES(?,?,?,?)')
        .bind(user.id,courseId,submittedScore,Math.floor(Date.now()/1000)).run();
    }
    if (Object.keys(body.progress).length === 0) {
      await env.DB.prepare('DELETE FROM kv_course_test_passes WHERE user_id=? AND course_id=?').bind(user.id,courseId).run();
    }
    const verifiedPass = hasTestFlag && (!!existingPass || submittedScore >= 8);
    const clean = {};
    for (const [key, value] of Object.entries(body.progress).slice(0, 100)) {
      const match = /^([0-9]+)-0$/.exec(key);
      if (!match || value !== true) continue;
      const index = Number(match[1]);
      if (index >= 0 && index < testIndex) clean[key] = true;
      else if (index === testIndex && verifiedPass) clean[key] = true;
    }
    await env.DB.prepare(`
      INSERT INTO kv_course_progress (user_id, course_id, progress_json, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, course_id) DO UPDATE SET progress_json = excluded.progress_json, updated_at = excluded.updated_at
    `).bind(user.id, courseId, JSON.stringify(clean), Math.floor(Date.now() / 1000)).run();
    const completed = Array.from({length:stageCount},(_,i)=>clean[i+'-0']===true).every(Boolean);
    let rewardKR = 0;
    if (completed && verifiedPass) {
      const rewardAmount = COURSE_REWARDS[courseId];
      const rewardResult = await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES(?,?,?,'reward',?,?,?)`)
        .bind(crypto.randomUUID(),user.id,rewardAmount,'Награда за завершение курса: '+(COURSE_TITLES[courseId]||courseId),'course-completion:'+user.id+':'+courseId,Math.floor(Date.now()/1000)).run();
      if (rewardResult?.meta?.changes) rewardKR = rewardAmount;
    }
    const learning = await syncLearningRewards(env, user.id, courseId, clean);
    const balance = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(user.id).first();
    return json({ ok: true, progress: clean, completed, rewardKR: completed ? rewardKR : 0, achievement:learning.unlocked?learning.achievementId:null, status:learning.status, completedCourses:learning.completedCourses||0, balance:Number(balance?.balance||0) });
  } catch (error) {
    const message = String(error?.message || 'Не удалось сохранить прогресс.');
    if (/no such column/i.test(message)) return json({ ok: false, error: 'Обновите структуру профиля: выполните миграцию 0007 в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}