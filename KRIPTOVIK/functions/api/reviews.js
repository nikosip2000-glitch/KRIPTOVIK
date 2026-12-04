import { json, currentUser } from './auth/_utils.js';

const OWNER='nikosip2000';
const MAX_VIDEO=50*1024*1024;
const VIDEO_TYPES=new Set(['video/mp4','video/webm','video/quicktime']);

async function ensureTable(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_reviews (
  id TEXT PRIMARY KEY,user_id TEXT NOT NULL,review_type TEXT NOT NULL CHECK(review_type IN ('text','video')),
  content TEXT,media_key TEXT,media_type TEXT,created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE
 )`).run();
}
function author(row){return {id:row.user_id,name:row.full_name||row.display_name||row.login||'Пользователь',avatar:row.avatar_data||''};}
function item(row){return {id:row.id,type:row.review_type,text:row.content||'',videoUrl:row.media_key?'/api/reviews/media?id='+encodeURIComponent(row.id):'',author:author(row),createdAt:row.created_at};}
async function list(env){
 const r=await env.DB.prepare(`SELECT r.id,r.user_id,r.review_type,r.content,r.media_key,r.media_type,r.created_at,u.login,u.display_name,u.full_name,u.avatar_data
 FROM kv_reviews r JOIN kv_users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 200`).all();
 return (r.results||[]).map(item);
}
export async function onRequestGet({env}){
 try{if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);await ensureTable(env);return json({ok:true,reviews:await list(env),videoEnabled:!!env.REVIEWS_MEDIA});}
 catch(e){return json({ok:false,error:String(e?.message||'Не удалось загрузить отзывы.')},500);}
}
export async function onRequestPost({request,env}){
 let key=null;
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Войдите в аккаунт, чтобы оставить отзыв.'},401);
  await ensureTable(env);
  const form=await request.formData();
  const text=String(form.get('text')||'').trim();
  const file=form.get('video');
  const hasFile=file instanceof File&&file.size>0;
  if(Boolean(text)===Boolean(hasFile))return json({ok:false,error:'Отправьте либо текстовый отзыв, либо одно видео.'},400);
  const id=crypto.randomUUID(),now=Math.floor(Date.now()/1000);
  if(hasFile){
   if(!VIDEO_TYPES.has(file.type))return json({ok:false,error:'Поддерживаются видео MP4, WebM и MOV.'},400);
   if(file.size>MAX_VIDEO)return json({ok:false,error:'Видео должно быть не больше 50 МБ.'},400);
   if(!env.REVIEWS_MEDIA)return json({ok:false,error:'Хранилище видео пока не подключено. Текстовые отзывы уже доступны.'},503);
   key='reviews/'+id;
   await env.REVIEWS_MEDIA.put(key,await file.arrayBuffer(),{httpMetadata:{contentType:file.type,cacheControl:'public, max-age=3600'}});
   await env.DB.prepare("INSERT INTO kv_reviews(id,user_id,review_type,content,media_key,media_type,created_at) VALUES(?,?,'video',NULL,?,?,?)").bind(id,user.id,key,file.type,now).run();
  }else{
   if(text.length>2000)return json({ok:false,error:'Текст отзыва — не более 2000 символов.'},400);
   await env.DB.prepare("INSERT INTO kv_reviews(id,user_id,review_type,content,media_key,media_type,created_at) VALUES(?,?,'text',?,NULL,NULL,?)").bind(id,user.id,text,now).run();
  }
  return json({ok:true,review:(await list(env)).find(x=>x.id===id)});
 }catch(e){if(key&&env.REVIEWS_MEDIA)try{await env.REVIEWS_MEDIA.delete(key)}catch{}return json({ok:false,error:String(e?.message||'Не удалось сохранить отзыв.')},500);}
}
export async function onRequestDelete({request,env}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  if(user.role!=='admin'||String(user.login||'').toLowerCase()!==OWNER)return json({ok:false,error:'Удалять отзывы может только владелец KRIPTOVIK.'},403);
  await ensureTable(env);
  const body=await request.json().catch(()=>({})),id=String(body.id||'').trim();
  if(!id)return json({ok:false,error:'Не указан отзыв.'},400);
  const review=await env.DB.prepare('SELECT media_key FROM kv_reviews WHERE id=?').bind(id).first();
  if(!review)return json({ok:false,error:'Отзыв не найден.'},404);
  await env.DB.prepare('DELETE FROM kv_reviews WHERE id=?').bind(id).run();
  if(review.media_key&&env.REVIEWS_MEDIA)await env.REVIEWS_MEDIA.delete(review.media_key);
  return json({ok:true});
 }catch(e){return json({ok:false,error:String(e?.message||'Не удалось удалить отзыв.')},500);}
}
