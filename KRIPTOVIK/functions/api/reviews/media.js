import { currentUser, json } from '../auth/_utils.js';
export async function onRequestGet({request,env}){
 try{
  if(!env.DB||!env.REVIEWS_MEDIA)return json({ok:false,error:'Хранилище видео не подключено.'},503);
  const id=new URL(request.url).searchParams.get('id')||'';
  const row=await env.DB.prepare("SELECT media_key,media_type FROM kv_reviews WHERE id=? AND review_type='video'").bind(id).first();
  if(!row)return json({ok:false,error:'Видео не найдено.'},404);
  const object=await env.REVIEWS_MEDIA.get(row.media_key);if(!object)return json({ok:false,error:'Видео не найдено.'},404);
  return new Response(object.body,{headers:{'Content-Type':row.media_type||'video/mp4','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
 }catch(e){return json({ok:false,error:String(e?.message||'Не удалось открыть видео.')},500);}
}
