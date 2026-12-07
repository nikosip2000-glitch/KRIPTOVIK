import { json, currentUser } from './auth/_utils.js';

export async function onRequestGet({request,env}) {
  try {
    if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
    const user=await currentUser(request,env);
    if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants (
      id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
    )`).run();
    const r=await env.DB.prepare("SELECT item_type,item_id,item_title,status,granted_by,created_at,updated_at FROM kv_access_grants WHERE user_id=? ORDER BY created_at DESC").bind(user.id).all();
    const history=(r.results||[]).map(x=>({itemType:x.item_type,itemId:x.item_id,title:x.item_title,status:x.status,source:x.granted_by==='cryptopay'?'Оплата Crypto Pay':'Выдано владельцем',grantedAt:x.created_at,updatedAt:x.updated_at}));
    return json({ok:true,access:history.filter(x=>x.status==='active'),history});
  }catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить покупки и доступы.')},500);}
}
