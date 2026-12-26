import { currentUser } from '../_utils.js';
const CALLBACK = 'https://kriptovik-site.pages.dev/api/auth/telegram/callback';
function b64url(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');}
function random(){return b64url(crypto.getRandomValues(new Uint8Array(32)));}
function cookie(name,value,maxAge){return name+'='+value+'; Path=/api/auth/telegram; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge;}
async function signedLink(uid,state,secret){const payload=b64url(new TextEncoder().encode(JSON.stringify({uid,state,exp:Math.floor(Date.now()/1000)+600})));const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(String(secret)),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload)));return payload+'.'+b64url(sig);}
export async function onRequestGet({request,env}) {
  const linkMode=new URL(request.url).searchParams.get('link')==='1';
  let linkedUser=null;
  if(linkMode){linkedUser=env.DB?await currentUser(request,env):null;if(!linkedUser)return Response.redirect(new URL('/login/?telegram=auth_required',request.url),302);}
  const clientId=String(env.TELEGRAM_CLIENT_ID||'').trim();
  if(!clientId||!env.TELEGRAM_CLIENT_SECRET) return new Response('Telegram Login не настроен: проверьте секреты Cloudflare.',{status:503});
  const state=random(), verifier=random(), nonce=random();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=b64url(new Uint8Array(digest));
  const url=new URL('https://oauth.telegram.org/auth');
  url.search=new URLSearchParams({client_id:clientId,redirect_uri:CALLBACK,response_type:'code',scope:'openid profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256'}).toString();
  const headers=new Headers({Location:url.toString(),'Cache-Control':'no-store'});
  headers.append('Set-Cookie',cookie('tg_state',state,600));
  headers.append('Set-Cookie',cookie('tg_verifier',verifier,600));
  headers.append('Set-Cookie',cookie('tg_nonce',nonce,600));
  if(linkMode)headers.append('Set-Cookie',cookie('tg_link',await signedLink(linkedUser.id,state,env.TELEGRAM_CLIENT_SECRET),600));
  else headers.append('Set-Cookie',cookie('tg_link','',0));
  return new Response(null,{status:302,headers});
}
