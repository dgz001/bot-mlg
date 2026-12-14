import {parseWhatsAppMarketProposal,type WhatsAppMarketProposal} from './market-proposal.ts';
import type {MarketResponse} from './market-response.ts';
export function marketNoticeMessageId(kind:'private'|'admin',noticeId:string){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(noticeId))throw Error('Invalid market notice ID');
 return 'MLG'+(kind==='private'?'PRIV':'ADMIN')+noticeId.replaceAll('-','').toUpperCase();
}
export type MarketEvent={group:string;messageId:string;participant:string;text:string;queuedAt?:number;mentions?:string[];expectedReceiverJid?:string;cardReading?:{week:string|null;playerName:string|null;confidence:number;text:string;imageHash:string};parsed:WhatsAppMarketProposal;localOnly?:boolean;adminNotified?:boolean;ticketId?:string;reviewedAt?:number;reviewedBy?:string;responses?:MarketResponse[];somadorRegistration?:{status:'waiting_config'|'pending'|'registered'|'blocked';registeredAt?:number;eventId?:string;lastAttemptAt?:number;attemptCount?:number;lastError?:string;noticeSent?:boolean}};
export type MarketChannel={kind:'transfer'|'trade'|'loan';group:string};
export type MarketReaction={id:string;revision:number;emoji:''|'🟠'|'🟢'|'🔴';lease:string;group:string;messageId:string;participant:string};
export function marketEvent(group:string,messageId:string,participant:string,text:string,channels:MarketChannel[],options:{allowMissingPlayerForCard?:boolean}={}):MarketEvent|null{
 const channel=channels.find(c=>c.group===group);if(!channel)return null;
 const parsed=parseWhatsAppMarketProposal(text,options);if(!parsed)return null;
 if(parsed.kind!==channel.kind)parsed.issues.push('Modelo de proposta diferente do grupo configurado.');
 return {group,messageId,participant,text,queuedAt:Date.now(),parsed:{...parsed,kind:channel.kind}};
}
export function canRecoverMarketMessage(type:string,group:string,timestampSeconds:unknown,captureSince:number,channels:MarketChannel[],now=Date.now()){
 if(type==='notify')return true;
 const at=Number(timestampSeconds)*1000;
 return type==='append'&&channels.some(c=>c.group===group)&&Number.isSafeInteger(at)&&captureSince>0&&at>=captureSince&&at<=now+60000;
}
export function marketHealthPayload(state:{marketInbox?:MarketEvent[];marketResponses?:{at:number}[]},options:{phase:string;enabled:boolean;healthy:boolean;blocked:boolean;groups:string[];now?:number}){
 const now=options.now??Date.now(),times=[...(state.marketInbox??[]).map(e=>e.queuedAt??now),...(state.marketResponses??[]).map(e=>e.at)].filter(Number.isFinite);
 return {phase:options.phase,enabled:options.enabled,healthy:options.healthy,blocked:options.blocked,groups:options.groups,proposalQueue:state.marketInbox?.length??0,responseQueue:state.marketResponses?.length??0,oldestAgeSeconds:Math.min(315360000,Math.max(0,Math.floor((now-(times.length?Math.min(...times):now))/1000)))};
}
export type MarketBatchStatus={group:string;batch:number;count:number;limit?:number;botLocked:boolean};
export function marketOperationsPayload(
 state:{marketInbox?:MarketEvent[];marketResponses?:{at:number}[]},
 options:{phase:string;enabled:boolean;healthy:boolean;blocked:boolean;groups:string[];now?:number},
 batches:MarketBatchStatus[],
 channels:MarketChannel[]
){
 const health=marketHealthPayload(state,options);
 return {...health,batches:batches.map(batch=>{
  const limit=Math.max(1,Math.floor(batch.limit??10)),count=Math.max(0,Math.floor(batch.count));
  return {group:batch.group,kind:channels.find(channel=>channel.group===batch.group)?.kind??'unconfigured',batch:batch.batch,count,limit,remaining:Math.max(0,limit-count),full:count>=limit,botLocked:batch.botLocked};
 })};
}
export function marketBridge(url:string,key:string,token:string,fetcher:typeof fetch=fetch){
 const source=new URL(url);
 if(source.protocol!=='https:'||!/^([a-z0-9-]+)\.supabase\.co$/.test(source.hostname)||!key||!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid market bridge configuration');
 return async<T=Record<string,unknown>>(action:string,payload:unknown={}):Promise<T>=>{
  const response=await fetcher(new URL('/rest/v1/rpc/bot_whatsapp_market_gate',source),{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_token:token,p_action:action,p_payload:payload}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Market bridge unavailable');
  const value=await response.json();if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid market bridge response');return value as T;
 };
}
export async function drainMarketInbox(state:{marketInbox?:MarketEvent[]},api:ReturnType<typeof marketBridge>,save:()=>Promise<void>){
 for(const event of [...(state.marketInbox??[])].slice(0,20)){
  const result=await api<{success:boolean;reason?:string}>('ingest',event);
  if(result.success!==true&&result.reason==='batch_closed')continue;
  if(result.success!==true)throw Error('Market proposal not confirmed');
  const previous=state.marketInbox;state.marketInbox=state.marketInbox?.filter(e=>!(e.group===event.group&&e.messageId===event.messageId&&e.text===event.text));
  try{await save();}catch(error){state.marketInbox=previous;throw error;}
 }
}
export async function deliverMarketReactions(api:ReturnType<typeof marketBridge>,send:(reaction:MarketReaction)=>Promise<void>,alive:()=>boolean){
 const {reactions}=await api<{reactions:MarketReaction[]}>('claim_reactions');
 if(!Array.isArray(reactions))throw Error('Invalid reaction list');
 for(const reaction of reactions){let sent=false;
  if(alive())try{await send(reaction);sent=true;}catch{}
  await api('ack_reaction',{id:reaction.id,revision:reaction.revision,emoji:reaction.emoji,lease:reaction.lease,sent});
 }
}
