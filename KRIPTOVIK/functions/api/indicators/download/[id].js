import { json, currentUser } from '../../auth/_utils.js';
export async function onRequestGet({request,env,params}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  const id=String(params?.id||'');
  if(!/^indicator-kr-(wavebeast|pulseriot|trendreaper|shadowflow|liquidityghost|voltrage|reversalchaos|breakoutbeast|marketpredator)$/.test(id))return json({ok:false,error:'Неизвестный индикатор.'},404);
  const grant=await env.DB.prepare("SELECT id FROM kv_access_grants WHERE user_id=? AND item_type='indicator' AND item_id=? AND status='active' LIMIT 1").bind(user.id,id).first();
  if(!grant)return json({ok:false,error:'Покупка не найдена. Сначала приобрети индикатор в магазине.'},403);
  const file=await env.DB.prepare('SELECT filename,content,size FROM kv_indicator_files WHERE item_id=? LIMIT 1').bind(id).first();
  if(!file)return json({ok:false,error:'Файл индикатора ещё не загружен владельцем сайта.'},404);
  return new Response(file.content,{status:200,headers:{'Content-Type':'application/octet-stream','Content-Length':String(file.size),'Content-Disposition':'attachment; filename="'+file.filename+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось скачать индикатор.')},500);}
}