const CALLBACK = 'https://kriptovik-site.pages.dev/api/auth/telegram/callback';
function b64url(bytes){let s='';for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');}
function random(){return b64url(crypto.getRandomValues(new Uint8Array(32)));}
function cookie(name,value,maxAge){return name+'='+value+'; Path=/api/auth/telegram; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge;}
export async function onRequestGet({env}) {
  const clientId=String(env.TELEGRAM_CLIENT_ID||'').trim();
  if(!clientId||!env.TELEGRAM_CLIENT_SECRET) return new Response('Telegram Login не настроен: проверьте секреты Cloudflare.',{status:503});
  const state=random(), verifier=random(), nonce=random();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=b64url(new Uint8Array(digest));
  const url=new URL('https://oauth.telegram.org/auth');
  url.search=new URLSearchParams({client_id:clientId,redirect_uri:CALLBACK,response_type:'code',scope:'openid profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256'}).toString();
  const headers=new Headers({Location:url.toString(),'Cache-Control':'no-store'});\n  headers.append('Set-Cookie',cookie('tg_state',state,600));\n  headers.append('Set-Cookie',cookie('tg_verifier',verifier,600));\n  headers.append('Set-Cookie',cookie('tg_nonce',nonce,600));\n  return new Response(null,{status:302,headers});
}
