import {createHash} from 'node:crypto';
import type {MarketEvent} from './platform-market.ts';
import type {MarketResponse} from './market-response.ts';

export type ConfirmedLoanRegistration = {
 source_event_id:string;
 proposal_group:string;
 proposal_message_id:string;
 confirmation_message_id:string;
 proposal_sender_jid:string;
 confirmer_jid:string;
 player_name:string;
 origin_club:string;
 destination_club:string;
 amount_eur:string;
};

export function confirmedLoanRegistration(event:MarketEvent,response:MarketResponse):ConfirmedLoanRegistration{
 if(event.parsed.kind!=='loan')throw Error('A proposta não é um empréstimo.');
 if(event.parsed.issues.length)throw Error('A proposta possui campos pendentes: '+event.parsed.issues.join('; '));
 if(response.decision!=='positive'||response.proposalMessageId!==event.messageId||response.group!==event.group)throw Error('A confirmação não está vinculada à proposta.');
 if(!event.participant||!response.participant||event.participant===response.participant)throw Error('O remetente da proposta e quem confirma precisam ser participantes diferentes.');
 if(!event.expectedReceiverJid)throw Error('O destinatário da proposta não foi identificado por menção explícita.');
 if(!event.parsed.origin||!event.parsed.destination||event.parsed.origin===event.parsed.destination)throw Error('Clubes de origem e destino inválidos.');
 if(event.parsed.playersFrom.length!==1)throw Error('O empréstimo deve conter exatamente um jogador.');
 if(!event.parsed.amountEuros||BigInt(event.parsed.amountEuros)<=0n)throw Error('Valor do empréstimo inválido.');
 const sourceId=createHash('sha256').update(event.group+'\0'+event.messageId).digest('hex');
 return {
  source_event_id:sourceId,
  proposal_group:event.group,
  proposal_message_id:event.messageId,
  confirmation_message_id:response.messageId,
  proposal_sender_jid:event.participant,
  confirmer_jid:response.participant,
  player_name:event.parsed.playersFrom[0]!,
  origin_club:event.parsed.origin,
  destination_club:event.parsed.destination,
  amount_eur:event.parsed.amountEuros
 };
}

export function somadorBotMarketClient(options:{url:string;publishableKey:string;botToken:string;fetcher?:typeof fetch}){
 const base=new URL(options.url);
 if(base.protocol!=='https:'||!/^([a-z0-9-]+)\.supabase\.co$/.test(base.hostname))throw Error('Somador Supabase URL inválida.');
 if(!options.publishableKey||options.publishableKey.length<10||options.botToken.length<32)throw Error('Credenciais de integração Somador ausentes ou inválidas.');
 const endpoint=new URL('/functions/v1/somador-bot-market',base).toString();
 const fetcher=options.fetcher??fetch;
 return async(input:ConfirmedLoanRegistration)=>{
  const response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json','apikey':options.publishableKey,'x-somador-bot-token':options.botToken},body:JSON.stringify({action:'record_loan',...input}),signal:AbortSignal.timeout(15000)});
  let result:Record<string,unknown>={};
  try{result=await response.json() as Record<string,unknown>}catch{}
  if(!response.ok||result.success!==true)throw Error(typeof result.error==='string'?result.error:'Somador não confirmou o registro da negociação.');
  return result;
 };
}
