import { json, randomToken, sha256, passwordHash, sessionCookie, SESSION_SECONDS } from '../_utils.js';
const CALLBACK='https://kriptovik-site.pages.dev/api/auth/telegram/callback';
function getCookie(request,name){const all=request.headers.get('Cookie')||'';for(const p of all.split(';')){const i=p.indexOf('=');if(i>=0&&p.slice(0,i).trim()===name)return p.slice(i+1).trim();}return '';}
function b64decode(value){const s=value.replace(/-/g,'+').replace(/_/g,'/');const raw=atob(s.padEnd(Math.ceil(s.length/4)*4,'='));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
function decodePart(value){return JSON.parse(new TextDecoder().decode(b64decode(value)));}
function clearCookies(){return ['tg_state=; Path=/api/auth/telegram; HttpOnly; Secure; SameSite=Lax; Max-Age=0','tg_verifier=; Path=/api/auth/telegram; HttpOnly; Secure; SameSite=Lax; Max-Age=0','tg_nonce=; Path=/api/auth/telegram; HttpOnly; Secure; SameSite=Lax; Max-Age=0','tg_link=; Path=/api/auth/telegram; HttpOnly; Secure; SameSite=Lax; Max-Age=0'];}
async function verifyLink(value,secret,state){const p=String(value||'').split('.');if(p.length!==2)return null;const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(secret)),{name:'HMAC',hash:'SHA-256'},false,['verify']);if(!await crypto.subtle.verify('HMAC',key,b64decode(p[1]),new TextEncoder().encode(p[0])))return null;const d=decodePart(p[0]);return d.uid&&d.state===state&&d.exp>=Math.floor(Date.now()/1000)?d:null;}
async function verifyIdToken(token,clientId,nonce){
 const parts=String(token||'').split('.');if(parts.length!==3)throw new Error('Telegram вернул некорректный токен.');
 const header=decodePart(parts[0]),claims=decodePart(parts[1]);
 if(header.alg!=='RS256'||!header.kid)throw new Error('Не поддержан алгоритм подписи Telegram.');
 const response=await fetch('https://oauth.telegram.org/.well-known/jwks.json',{headers:{Accept:'application/json'}});
 if(!response.ok)throw new Error('Не удалось получить ключи проверки Telegram.');
 const jwks=await response.json(),jwk=jwks.keys?.find(k=>k.kid===header.kid);
 if(!jwk)throw new Error('Ключ подписи Telegram не найден.');
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,b64decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1]));
 const now=Math.floor(Date.now()/1000),aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
 if(!valid||claims.iss!=='https://oauth.telegram.org'||!aud.includes(clientId)||!claims.exp||claims.exp<now||!claims.sub||claims.nonce!==nonce)throw new Error('Не удалось подтвердить подлинность входа Telegram.');
 return claims;
}
export async function onRequestGet({request,env}){
 const url=new URL(request.url),code=url.searchParams.get('code'),state=url.searchParams.get('state');
 const expected=getCookie(request,'tg_state'),verifier=getCookie(request,'tg_verifier'),nonce=getCookie(request,'tg_nonce'),linkCookie=getCookie(request,'tg_link');
 const linkMode=!!linkCookie;
 const headers=new Headers({'Cache-Control':'no-store','Location':linkMode?'/cabinet/?telegram=error':'/login/?telegram=error'});
 for(const c of clearCookies())headers.append('Set-Cookie',c);
 try{
  if(url.searchParams.get('error'))throw new Error('Вход через Telegram отменён.');
  if(!code||!state||!expected||state!==expected||!verifier||!nonce)throw new Error('Проверка безопасности Telegram не пройдена. Начните вход заново.');
  if(!env.DB||!env.TELEGRAM_CLIENT_ID||!env.TELEGRAM_CLIENT_SECRET)throw new Error('Не настроена база данных или секреты Telegram.');
  const basic=btoa(String(env.TELEGRAM_CLIENT_ID)+':'+String(env.TELEGRAM_CLIENT_SECRET));
  const body=new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:CALLBACK,client_id:String(env.TELEGRAM_CLIENT_ID),code_verifier:verifier});
  const tokenResponse=await fetch('https://oauth.telegram.org/token',{method:'POST',headers:{Authorization:'Basic '+basic,'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body});
  const tokenData=await tokenResponse.json();
  if(!tokenResponse.ok||!tokenData.id_token)throw new Error('Telegram не подтвердил авторизацию.');
  const claims=await verifyIdToken(tokenData.id_token,String(env.TELEGRAM_CLIENT_ID),nonce);
  if(claims.id===undefined||claims.id===null||!/^\d+$/.test(String(claims.id)))throw new Error('Telegram не передал числовой ID профиля. Проверьте scope profile.');
  const telegramId=String(claims.id),now=Math.floor(Date.now()/1000);
  if(linkMode){
   const link=await verifyLink(linkCookie,env.TELEGRAM_CLIENT_SECRET,state);
   if(!link)throw new Error('Ссылка привязки устарела. Начните заново из личного кабинета.');
   const target=await env.DB.prepare('SELECT id,telegram_id FROM kv_users WHERE id=? LIMIT 1').bind(link.uid).first();
   if(!target)throw new Error('Аккаунт для привязки не найден.');
   const owner=await env.DB.prepare('SELECT id FROM kv_users WHERE telegram_id=? LIMIT 1').bind(telegramId).first();
   if(owner&&owner.id!==link.uid)throw new Error('Этот Telegram уже привязан к другому аккаунту.');
   if(target.telegram_id&&target.telegram_id!==telegramId)throw new Error('К аккаунту уже привязан другой Telegram.');
   if(!target.telegram_id){const updated=await env.DB.prepare('UPDATE kv_users SET telegram_id=?,telegram_username=? WHERE id=? AND telegram_id IS NULL').bind(telegramId,String(claims.preferred_username||'').slice(0,64),link.uid).run();if(updated.meta?.changes===0)throw new Error('Не удалось завершить привязку. Попробуйте ещё раз.');}
   headers.set('Location','/cabinet/?telegram=linked');return new Response(null,{status:302,headers});
  }
  let user=await env.DB.prepare('SELECT id, login, display_name, role FROM kv_users WHERE telegram_id=? LIMIT 1').bind(telegramId).first();
  if(!user){
   const login=('tg'+telegramId.replace(/[^0-9]/g,'')).slice(0,24);
   const byLogin=await env.DB.prepare('SELECT id, login, display_name, role, telegram_id FROM kv_users WHERE login=? LIMIT 1').bind(login).first();
   if(byLogin){
    if(byLogin.telegram_id&&byLogin.telegram_id!==telegramId)throw new Error('Логин Telegram уже связан с другим Telegram ID. Обратитесь в поддержку.');
    if(!byLogin.telegram_id){
     const linked=await env.DB.prepare('UPDATE kv_users SET telegram_id=?,telegram_username=? WHERE id=? AND telegram_id IS NULL').bind(telegramId,String(claims.preferred_username||'').slice(0,64),byLogin.id).run();
     if(linked.meta?.changes===0)throw new Error('Не удалось привязать Telegram к существующему аккаунту. Повторите вход.');
    }
    user=byLogin;
   }else{
    const id=crypto.randomUUID(),password=randomToken();
    const hashed=await passwordHash(password);
    const name=String(claims.name||claims.preferred_username||('Telegram '+telegramId)).trim().slice(0,40)||('Telegram '+telegramId);
    await env.DB.prepare('INSERT INTO kv_users (id,login,display_name,password_hash,password_salt,password_iterations,role,created_at,telegram_id,telegram_username) VALUES (?,?,?,?,?,?,?,?,?,?)')
     .bind(id,login,name,hashed.hash,hashed.salt,100000,'user',now,telegramId,String(claims.preferred_username||'').slice(0,64)).run();
    user={id,login,display_name:name,role:'user'};
   }
  }
  const token=randomToken();
  await env.DB.prepare('INSERT INTO kv_sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(await sha256(token),user.id,now+SESSION_SECONDS,now).run();
  headers.set('Location','/cabinet/');
  headers.append('Set-Cookie',sessionCookie(token));
  return new Response(null,{status:302,headers});
 }catch(error){
  const msg=String(error?.message||'Ошибка входа через Telegram.');
  headers.set('Location',(linkMode?'/cabinet/?telegram=error&reason=':'/login/?telegram=error&reason=')+encodeURIComponent(msg.slice(0,180)));
  return new Response(null,{status:302,headers});
 }
}
