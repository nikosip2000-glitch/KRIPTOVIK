import { json, readJson, currentUser } from '../auth/_utils.js';

async function ensureProgressTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS kv_course_progress (
      user_id TEXT NOT NULL, course_id TEXT NOT NULL,
      progress_json TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, course_id),
      FOREIGN KEY (user_id) REFERENCES kv_users(id) ON DELETE CASCADE
    )
  `).run();
}

async function syncLearningRewards(env, userId, progress) {
  const firstLesson = progress['0-0'] === true;
  const completed = Array.from({ length: 7 }, (_, i) => progress[i + '-0'] === true).every(Boolean);
  const row = await env.DB.prepare('SELECT status, achievements_json FROM kv_users WHERE id = ? LIMIT 1').bind(userId).first();
  if (!row) return;
  let achievements = [];
  try { const parsed = JSON.parse(row.achievements_json || '[]'); if (Array.isArray(parsed)) achievements = parsed; } catch {}
  if (firstLesson && !achievements.includes('first-step')) achievements.push('first-step');
  if (completed && !achievements.includes('intro-graduate')) achievements.push('intro-graduate');
  const status = completed && (row.status || 'Новичок') === 'Новичок' ? 'Ученик' : (row.status || 'Новичок');
  await env.DB.prepare('UPDATE kv_users SET status = ?, achievements_json = ? WHERE id = ?')
    .bind(status, JSON.stringify(achievements), userId).run();
}

const COURSE_REWARDS = {"intro-trading":50,"crypto-basics":100,"crypto-everyday":80,"walt-wallet":150,"crypto-market":150,"crypto-wallets":100,"forex-basics":150,"forex-mt5":120,"gold-basics":200,"gold-tuda-suda":300,"algo-basics":100,"algo-mt5":120,"algo-strategies":150,"algo-testing":120,"algo-multibot":500};
const COURSE_STAGE_COUNTS = {'intro-trading':7,'crypto-everyday':6,'walt-wallet':6,'crypto-basics':6,'crypto-market':6,'crypto-wallets':6,'forex-basics':6,'forex-mt5':6,'gold-basics':6,'gold-tuda-suda':6,'algo-basics':6,'algo-mt5':6,'algo-strategies':6,'algo-testing':6,'algo-multibot':6};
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
    const clean = {};
    for (const [key, value] of Object.entries(body.progress).slice(0, 100)) {
      if (/^(?:[0-7]-[0-9]|module-[0-7]-passed)$/.test(key) && value === true) clean[key] = true;
    }
    await ensureProgressTable(env);
    await env.DB.prepare(`
      INSERT INTO kv_course_progress (user_id, course_id, progress_json, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, course_id) DO UPDATE SET progress_json = excluded.progress_json, updated_at = excluded.updated_at
    `).bind(user.id, courseId, JSON.stringify(clean), Math.floor(Date.now() / 1000)).run();
    const stageCount = COURSE_STAGE_COUNTS[courseId];
    const completed = Array.from({length:stageCount},(_,i)=>clean[i+'-0']===true).every(Boolean);
    let rewardKR = 0;
    if (completed) {
      const rewardAmount = COURSE_REWARDS[courseId];
      const rewardResult = await env.DB.prepare(`INSERT OR IGNORE INTO kv_kr_transactions(id,user_id,amount,operation,description,reference_id,created_at) VALUES(?,?,?,'reward',?,?,?)`)
        .bind(crypto.randomUUID(),user.id,rewardAmount,'Награда за завершение курса: '+courseId,'course-completion:'+user.id+':'+courseId,Math.floor(Date.now()/1000)).run();
      if (rewardResult?.meta?.changes) rewardKR = rewardAmount;
    }
    if (courseId === 'intro-trading') await syncLearningRewards(env, user.id, clean);
    const balance = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS balance FROM kv_kr_transactions WHERE user_id=?').bind(user.id).first();
    return json({ ok: true, progress: clean, completed, rewardKR: completed ? rewardKR : 0, balance:Number(balance?.balance||0) });
  } catch (error) {
    const message = String(error?.message || 'Не удалось сохранить прогресс.');
    if (/no such column/i.test(message)) return json({ ok: false, error: 'Обновите структуру профиля: выполните миграцию 0007 в D1.' }, 503);
    return json({ ok: false, error: message }, 500);
  }
}