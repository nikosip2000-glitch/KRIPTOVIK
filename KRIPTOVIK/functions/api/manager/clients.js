import { json, currentUser } from '../auth/_utils.js';

export async function onRequestGet({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const manager=await currentUser(request,env);
    if(!manager)return json({ok:false,error:'Необходима авторизация.'},401);
    if(manager.account_type!=='manager'||manager.role==='admin')return json({ok:false,error:'Раздел доступен только менеджерам.'},403);
    const own=await env.DB.prepare("SELECT referral_code FROM kv_users WHERE id=? AND account_type='manager'").bind(manager.id).first();
    const result=await env.DB.prepare(`SELECT u.id,u.login,u.display_name,u.full_name,u.phone,u.status,u.achievements_json,u.created_at,u.manager_id
      FROM kv_users u WHERE u.account_type='client' AND u.manager_id=? ORDER BY u.created_at DESC`).bind(manager.id).all();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
    const clients=[];
    for(const row of result.results||[]){
      let progress={},updatedAt=null;
      try{const p=await env.DB.prepare('SELECT progress_json,updated_at FROM kv_course_progress WHERE user_id=? AND course_id=? LIMIT 1').bind(row.id,'intro-trading').first();progress=JSON.parse(p?.progress_json||'{}');updatedAt=p?.updated_at||null;}catch{}
      let achievements=[];try{const a=JSON.parse(row.achievements_json||'[]');if(Array.isArray(a))achievements=a;}catch{}
      const done=Object.keys(progress).filter(k=>/^\d+-0$/.test(k)&&progress[k]===true).length;
      const grants=await env.DB.prepare("SELECT item_type,item_title FROM kv_access_grants WHERE user_id=? AND status='active' ORDER BY created_at DESC").bind(row.id).all();
      const access=(grants.results||[]).map(x=>({itemType:x.item_type,title:x.item_title}));
      clients.push({id:row.id,login:row.login,name:row.full_name||row.display_name||row.login,phone:row.phone||'',status:row.status||'Новичок',achievements,createdAt:new Date(Number(row.created_at)*1000).toLocaleDateString('ru-RU'),course:{title:'Вводное обучение',done,total:7,percent:Math.round(done/7*100),updatedAt},access});
    }
    return json({ok:true,manager:{id:manager.id,login:manager.login,referralCode:own?.referral_code||manager.login},clients});
  }catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить клиентов.')},500);}
}
