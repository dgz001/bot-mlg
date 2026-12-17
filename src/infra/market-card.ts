import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {cardWeekTier,type ExternalMarketTier} from './external-market-pricing.ts';

export type CardReading={week:ExternalMarketTier|null;playerName:string|null;confidence:number;text:string;imageHash:string};

const ignoredNameLines=new Set(['dragan','gir ar','girar','jogador','idade','nivel','nível','mat','ca','mlg','j1 league']);
function normalizeCandidate(value:string){
 return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]+/g,' ').trim();
}
export function extractCardPlayerName(text:string):string|null{
 const lines=text.split(/\r?\n/).map(line=>line.trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu,'')).filter(Boolean);
 const candidates=lines.filter(line=>{
  const words=line.split(/\s+/);
  if(words.length<2||words.length>4||/\d/.test(line))return false;
  if(!/^[\p{L}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){1,3}$/u.test(line))return false;
  return !ignoredNameLines.has(normalizeCandidate(line));
 });
 if(!candidates.length)return null;
 const distinct=[...new Set(candidates.map(normalizeCandidate))];
 // The banner and the player-card title can repeat the same name. Conflicting
 // candidate names are ambiguous and must be confirmed manually.
 if(distinct.length!==1)return null;
 return candidates[0]!.replace(/\s+/g,' ').slice(0,100);
}

export function resolveCardReading(caption:string,text:string,confidence:number,imageHash:string):CardReading{
 const written=cardWeekTier(caption),scanned=cardWeekTier(text);
 const standalone=[...text.split(/\r?\n/).map(line=>line.trim().toUpperCase().replace(/^[^A-Z]+|[^A-Z]+$/g,'')).filter(line=>/^[A-I]$/.test(line))];
 const uniqueStandalone=[...new Set(standalone)];
 const standaloneWeek=confidence>=80&&uniqueStandalone.length===1?uniqueStandalone[0] as ExternalMarketTier:null;
 const detected=scanned??standaloneWeek;
 const week=written&&detected&&written!==detected?null:written??(confidence>=65?detected:null);
 return {week,playerName:confidence>=65?extractCardPlayerName(text):null,confidence,text:text.slice(0,4000),imageHash};
}

export async function readMarketCard(bytes:Buffer,caption:string):Promise<CardReading>{
 if(!bytes.length||bytes.length>4*1024*1024)throw Error('Card image exceeds the allowed size');
 const {createWorker}=await import('tesseract.js');
 let worker:Awaited<ReturnType<typeof createWorker>>|undefined;let timer:ReturnType<typeof setTimeout>|undefined;let cancelled=false;
 const job=(async()=>{try{
  worker=await createWorker('eng',1,{langPath:fileURLToPath(new URL('../../assets/',import.meta.url)),cacheMethod:'none',gzip:true,errorHandler:()=>{}});if(cancelled)throw Error('Card reading timed out');
  const result=await worker.recognize(bytes);
  return resolveCardReading(caption,result.data.text,result.data.confidence??0,createHash('sha256').update(bytes).digest('hex'));
 }finally{if(worker)await worker.terminate().catch(()=>{});}})();
 try{return await Promise.race([job,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{cancelled=true;void worker?.terminate().catch(()=>{});reject(Error('Card reading timed out'));},30000);})]);}
 finally{if(timer)clearTimeout(timer);}
}
