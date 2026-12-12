import { json, currentUser, readJson, randomToken } from '../auth/_utils.js';
import { ensureKREconomy } from '../kr/_supply.js';

const STATUSES = ['Новичок', 'Ученик', 'Мастер', 'Трейдер', 'Аналитик'];
const ACHIEVEMENTS = new Set(['first-step','intro-graduate','market-observer','risk-guardian','strategy-builder','terminal-explorer','indicator-reader','active-member']);
const OWNER = 'nikosip2000';

async function requireOwner(request, env) {
  if (!env.DB) return { error: json({ ok:false,error:'База данных не подключена.' },503) };
  const user = await currentUser(request, env);
  if (!user) return { error: json({ ok:false,error:'Необходима авторизация.' },401) };
  if (user.role !== 'admin' || String(user.login).toLowerCase() !== OWNER) return { error: json({ ok:false,error:'Недостаточно прав.' },403) };
  return { user };
}
function parseAchievements(value) {
  try { const a=JSON.parse(value||'[]'); return Array.isArray(a)?a.filter(x=>ACHIEVEMENTS.has(x)):[]; } catch { return []; }
}
async function ensureAccessTable(env) { await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run(); await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_kr_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,amount INTEGER NOT NULL,operation TEXT NOT NULL,description TEXT NOT NULL,reference_id TEXT UNIQUE,created_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run(); await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_kv_kr_transactions_user ON kv_kr_transactions(user_id,created_at)').run(); }
async function userDetails(env, rows) {
  const users=[];
  for (const row of rows) {
    let progress={}; let courses=[]; let access=[];
    let availableAccess=[];
    try { const g=await env.DB.prepare("SELECT id,item_type,item_id,item_title,status,created_at FROM kv_access_grants WHERE user_id=? ORDER BY created_at DESC").bind(row.id).all(); access=(g.results||[]).map(x=>({id:x.id,itemType:x.item_type,itemId:x.item_id,title:x.item_title,status:x.status,grantedAt:x.created_at})); } catch {}
    try {
      const ca=await env.DB.prepare('SELECT course_id,course_title,access_type,created_at FROM kv_course_access WHERE user_id=? ORDER BY created_at DESC').bind(row.id).all();
      availableAccess=(ca.results||[]).map(x=>({itemType:'course',itemId:x.course_id,title:x.course_title,source:x.course_id==='intro-trading'?'Вводное обучение':(x.access_type==='manual'?'Выдано владельцем':'Доступ к курсу'),grantedAt:x.created_at}));
      if(!availableAccess.some(x=>x.itemId==='intro-trading'))availableAccess.unshift({itemType:'course',itemId:'intro-trading',title:'Основы трейдинга с MetaTrader 5',source:'Бесплатное вводное обучение'});
    } catch {}
    for(const grant of access.filter(x=>x.status==='active')){
      const key=grant.itemType+':'+grant.itemId;
      const found=availableAccess.find(x=>x.itemType+':'+x.itemId===key);
      if(found){found.source='Выдано владельцем';found.grantId=grant.id;}
      else availableAccess.push({...grant,source:'Выдано владельцем',grantId:grant.id});
    }
    try {
      const p=await env.DB.prepare('SELECT progress_json, updated_at FROM kv_course_progress WHERE user_id = ? AND course_id = ? LIMIT 1').bind(row.id,'intro-trading').first();
      progress=JSON.parse(p?.progress_json||'{}');
      if(p) courses.push({courseId:'intro-trading',title:'Вводное обучение',progress:Object.keys(progress).filter(k=>/^\d+-0$/.test(k)&&progress[k]===true).length,total:7,percent:Math.round(Object.keys(progress).filter(k=>/^\d+-0$/.test(k)&&progress[k]===true).length/7*100),updatedAt:p.updated_at});
    } catch {}
    users.push({
      id:row.id,login:row.login,name:row.full_name||row.display_name||row.login,fullName:row.full_name||'',phone:row.phone||'',
      accountType:row.account_type||'client',status:String(row.login||'').toLowerCase()===OWNER?'Колян':(row.account_type==='manager'?'Новичок':(row.status||'Новичок')),achievements:parseAchievements(row.achievements_json),
      managerId:row.manager_id||'',managerName:row.manager_name||'',referralCode:row.referral_code||'',
      createdAt:new Date(Number(row.created_at)*1000).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}),
      courses,progress,access,availableAccess,krBalance:Math.trunc(Number(row.kr_balance||0))
    });
  }
  return users;
}
export async function onRequestGet({request,env}) {
  try {
    const auth=await requireOwner(request,env); if(auth.error)return auth.error;
    await ensureAccessTable(env);
    await ensureKREconomy(env);
    const result=await env.DB.prepare(`SELECT u.id,u.login,u.display_name,u.full_name,u.phone,u.role,u.created_at,u.account_type,u.status,u.achievements_json,u.manager_id,u.referral_code,m.full_name AS manager_name,(SELECT COALESCE(SUM(t.amount),0) FROM kv_kr_transactions t WHERE t.user_id=u.id) AS kr_balance
      FROM kv_users u LEFT JOIN kv_users m ON m.id=u.manager_id ORDER BY u.created_at DESC`).all();
    return json({ok:true,users:await userDetails(env,result.results||[])});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось загрузить пользователей.')},500); }
}
export async function onRequestPost({request,env}) {
  try {
    const auth=await requireOwner(request,env); if(auth.error)return auth.error;
    const body=await readJson(request), id=String(body.id||'').trim();
    if(!id)return json({ok:false,error:'Не указан пользователь.'},400);
    const target=await env.DB.prepare('SELECT id,login,account_type,role,referral_code FROM kv_users WHERE id=? LIMIT 1').bind(id).first();
    if(!target)return json({ok:false,error:'Пользователь не найден.'},404);
    if(String(target.login).toLowerCase()===OWNER)return json({ok:false,error:'Настройки владельца защищены.'},403);
    const accountType=body.accountType==='manager'?'manager':body.accountType==='client'?'client':'';
    if(!accountType)return json({ok:false,error:'Выберите тип аккаунта.'},400);
    const status=accountType==='manager'?'Новичок':String(body.status||'Новичок');
    if(accountType==='client'&&!STATUSES.includes(status))return json({ok:false,error:'Недопустимый статус.'},400);
    let managerId=null;
    if(accountType==='client'&&body.managerId){
      managerId=String(body.managerId);
      const manager=await env.DB.prepare("SELECT id FROM kv_users WHERE id=? AND account_type='manager' AND role='user' LIMIT 1").bind(managerId).first();
      if(!manager)return json({ok:false,error:'Выбранный менеджер не найден.'},400);
    }
    const achievements=Array.isArray(body.achievements)?[...new Set(body.achievements.filter(x=>ACHIEVEMENTS.has(x)))]:parseAchievements((await env.DB.prepare('SELECT achievements_json FROM kv_users WHERE id=?').bind(id).first())?.achievements_json);
    const fullName=body.fullName===undefined?undefined:String(body.fullName).trim().slice(0,100);
    const phone=body.phone===undefined?undefined:String(body.phone).trim().slice(0,40);
    const referralCode=accountType==='manager'?(target.referral_code||randomToken()):null;
    if(fullName!==undefined&&phone!==undefined){
      await env.DB.prepare('UPDATE kv_users SET account_type=?,status=?,achievements_json=?,manager_id=?,full_name=?,phone=?,referral_code=? WHERE id=?')
        .bind(accountType,status,JSON.stringify(achievements),managerId,fullName,phone,referralCode,id).run();
    } else {
      await env.DB.prepare('UPDATE kv_users SET account_type=?,status=?,achievements_json=?,manager_id=?,referral_code=? WHERE id=?')
        .bind(accountType,status,JSON.stringify(achievements),managerId,referralCode,id).run();
    }
    return json({ok:true,user:{id,accountType,status,achievements,managerId,referralCode}});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось сохранить пользователя.')},500); }
}
export async function onRequestDelete({request,env}) {
  try {
    const auth=await requireOwner(request,env); if(auth.error)return auth.error;
    const body=await readJson(request),id=String(body.id||'').trim();
    if(!id)return json({ok:false,error:'Не указан пользователь.'},400);
    const target=await env.DB.prepare('SELECT id,login,account_type,role FROM kv_users WHERE id=? LIMIT 1').bind(id).first();
    if(!target)return json({ok:false,error:'Пользователь не найден.'},404);
    if(String(target.login).toLowerCase()===OWNER||target.role==='admin')return json({ok:false,error:'Удаление владельца и администраторов запрещено.'},403);
    if(target.account_type==='manager'){
      await env.DB.prepare('UPDATE kv_users SET manager_id=NULL WHERE manager_id=?').bind(id).run();
    }
    await env.DB.prepare('DELETE FROM kv_sessions WHERE user_id=?').bind(id).run();
    await env.DB.prepare('DELETE FROM kv_users WHERE id=?').bind(id).run();
    return json({ok:true,deletedId:id});
  } catch(error) { return json({ok:false,error:String(error?.message||'Не удалось удалить аккаунт.')},500); }
}
