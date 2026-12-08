import { json, currentUser } from '../auth/_utils.js';
const PRODUCTS={
 'indicator-kr-wavebeast':'KR_WaveBeast.ex5','indicator-kr-pulseriot':'KR_PulseRiot.ex5','indicator-kr-trendreaper':'KR_TrendReaper.ex5',
 'indicator-kr-shadowflow':'KR_ShadowFlow.ex5','indicator-kr-liquidityghost':'KR_LiquidityGhost.ex5','indicator-kr-voltrage':'KR_VoltRage.ex5',
 'indicator-kr-reversalchaos':'KR_ReversalChaos.ex5','indicator-kr-breakoutbeast':'KR_BreakoutBeast.ex5','indicator-kr-marketpredator':'KR_MarketPredator.ex5'
};
async function unzipEntries(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let eocd=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65558);i--){if(v.getUint32(i,true)===0x06054b50){eocd=i;break;}}
 if(eocd<0)throw new Error('Не удалось прочитать ZIP-архив.');
 const count=v.getUint16(eocd+10,true);let pos=v.getUint32(eocd+16,true);const out=[];
 for(let n=0;n<count;n++){
  if(v.getUint32(pos,true)!==0x02014b50)throw new Error('Повреждённая структура ZIP.');
  const method=v.getUint16(pos+10,true),compressed=v.getUint32(pos+20,true),nameLen=v.getUint16(pos+28,true),extraLen=v.getUint16(pos+30,true),commentLen=v.getUint16(pos+32,true),local=v.getUint32(pos+42,true);
  const name=new TextDecoder().decode(bytes.slice(pos+46,pos+46+nameLen));pos+=46+nameLen+extraLen+commentLen;
  const filename=name.split('/').pop();if(!PRODUCTS||!Object.values(PRODUCTS).includes(filename))continue;
  if(v.getUint32(local,true)!==0x04034b50)throw new Error('Повреждённый файл '+filename);
  const ln=v.getUint16(local+26,true),le=v.getUint16(local+28,true),offset=local+30+ln+le,compressedBytes=bytes.slice(offset,offset+compressed);
  let content;
  if(method===0)content=compressedBytes;
  else if(method===8){const stream=new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));content=new Uint8Array(await new Response(stream).arrayBuffer());}
  else throw new Error('Неподдерживаемый тип сжатия в '+filename);
  out.push({filename,content});
 }
 return out;
}
export async function onRequestPost({request,env}){
 try{
  if(!env.DB)return json({ok:false,error:'База данных не подключена.'},503);
  const user=await currentUser(request,env);if(!user)return json({ok:false,error:'Необходима авторизация.'},401);
  if(String(user.login||'').toLowerCase()!=='nikosip2000'&&user.role!=='owner')return json({ok:false,error:'Доступ только владельцу сайта.'},403);
  const form=await request.formData(),file=form.get('archive');if(!file||typeof file.arrayBuffer!=='function')return json({ok:false,error:'Выбери ZIP-архив с индикаторами.'},400);
  const entries=await unzipEntries(new Uint8Array(await file.arrayBuffer()));
  if(entries.length!==9)return json({ok:false,error:'В архиве найдено '+entries.length+' из 9 ожидаемых индикаторов. Проверь архив.'},400);
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS kv_indicator_files(item_id TEXT PRIMARY KEY,filename TEXT NOT NULL,content BLOB NOT NULL,size INTEGER NOT NULL,updated_at INTEGER NOT NULL)').run();
  const now=Math.floor(Date.now()/1000);
  for(const entry of entries){const itemId=Object.keys(PRODUCTS).find(k=>PRODUCTS[k]===entry.filename);await env.DB.prepare('INSERT INTO kv_indicator_files(item_id,filename,content,size,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(item_id) DO UPDATE SET filename=excluded.filename,content=excluded.content,size=excluded.size,updated_at=excluded.updated_at').bind(itemId,entry.filename,entry.content,entry.content.length,now).run();}
  return json({ok:true,uploaded:entries.map(x=>x.filename),count:entries.length});
 }catch(error){return json({ok:false,error:String(error?.message||'Не удалось загрузить архив индикаторов.')},500);}
}