import { json, readJson, currentUser } from '../auth/_utils.js';
const COURSES={"intro-trading":"Вводное обучение","crypto-basics":"КРИПТОБАЗА","crypto-everyday":"Плати криптой","walt-wallet":"WALT — КРИПТОПОРТФЕЛЬ И ВОЗМОЖНОСТИ КОШЕЛЬКА","crypto-market":"КАК РАБОТАЕТ КРИПТОРЫНОК","crypto-wallets":"КОШЕЛЬКИ И БЕЗОПАСНОСТЬ","forex-basics":"ФОРЕКС С НУЛЯ","forex-mt5":"ФОРЕКС В MT5","gold-basics":"ЗОЛОТО: ОСНОВЫ ТОРГОВЛИ","gold-tuda-suda":"ТУДА-СЮДА","algo-basics":"АЛГОТРЕЙДИНГ С НУЛЯ","algo-mt5":"СОВЕТНИКИ В MT5","algo-strategies":"СТРАТЕГИИ И НАСТРОЙКИ РОБОТОВ","algo-testing":"ТЕСТИРОВАНИЕ РОБОТОВ В MT5","algo-multibot":"MULTIBOT — ФЛАГМАН KRIPTOVIK"};
const PAID_COURSES=new Set(["walt-wallet","crypto-market","crypto-wallets","forex-basics","forex-mt5","gold-basics","gold-tuda-suda","algo-mt5","algo-strategies","algo-testing","algo-multibot"]);
async function ensureCourseAccessTable(env){
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_course_access(user_id TEXT NOT NULL,course_id TEXT NOT NULL,course_title TEXT NOT NULL,access_type TEXT NOT NULL DEFAULT 'self-study',created_at INTEGER NOT NULL,PRIMARY KEY(user_id,course_id),FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
 await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv_access_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,item_type TEXT NOT NULL,item_id TEXT NOT NULL,item_title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',granted_by TEXT NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,FOREIGN KEY(user_id) REFERENCES kv_users(id) ON DELETE CASCADE)`).run();
}
export async function onRequestGet({request,env}){
 try{if(!env.DB)return json({ok:false,error:'База D1 не подключена.'},503);const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Войдите в аккаунт, чтобы увидеть свои курсы.'},401);await ensureCourseAccessTable(env);
 const result=await env.DB.prepare("SELECT c.course_id,c.course_title,c.access_type,c.created_at FROM kv_course_access c WHERE c.user_id=? AND (c.course_id NOT IN ('walt-wallet','crypto-market','crypto-wallets','forex-basics','forex-mt5','gold-basics','gold-tuda-suda','algo-mt5','algo-strategies','algo-testing','algo-multibot') OR EXISTS(SELECT 1 FROM kv_access_grants g WHERE g.user_id=c.user_id AND g.item_type='course' AND g.item_id=c.course_id AND g.status='active')) ORDER BY c.created_at DESC").bind(user.id).all();
 return json({ok:true,courses:(result.results||[]).map(row=>({courseId:row.course_id,title:row.course_title,accessType:row.access_type,grantedAt:row.created_at}))});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить курсы.')},500);}
}
export async function onRequestPost({request,env}){
 try{if(!env.DB)return json({ok:false,error:'База D1 не подключена.'},503);const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Войдите в аккаунт, чтобы получить доступ к курсу.'},401);
 const body=await readJson(request),courseId=String(body.courseId||''),courseTitle=COURSES[courseId];if(!courseTitle)return json({ok:false,error:'Неизвестный курс.'},400);await ensureCourseAccessTable(env);
 if(PAID_COURSES.has(courseId)){const existing=await env.DB.prepare("SELECT item_id FROM kv_access_grants WHERE user_id=? AND item_type='course' AND item_id=? AND status='active' LIMIT 1").bind(user.id,courseId).first();if(!existing)return json({ok:false,paymentRequired:true,error:'Этот курс платный. Сначала оплати его через Crypto Pay.'},402);}
 else{const now=Math.floor(Date.now()/1000);await env.DB.prepare("INSERT OR IGNORE INTO kv_course_access(user_id,course_id,course_title,access_type,created_at) VALUES(?,?,?,'self-study',?)").bind(user.id,courseId,courseTitle,now).run();}
 const access=await env.DB.prepare('SELECT course_id,course_title,access_type,created_at FROM kv_course_access WHERE user_id=? AND course_id=? LIMIT 1').bind(user.id,courseId).first();
 return json({ok:true,access:{courseId:access.course_id,title:access.course_title,accessType:access.access_type,grantedAt:access.created_at}},201);
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось открыть доступ к курсу.')},500);}
}