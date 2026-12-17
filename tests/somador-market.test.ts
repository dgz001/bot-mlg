import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWhatsAppMarketProposal} from '../src/infra/market-proposal.ts';
import {marketResponse} from '../src/infra/market-response.ts';
import {confirmedLoanRegistration} from '../src/infra/somador-market.ts';

const group='120363000000000000@g.us';
const sender='5511999999999@s.whatsapp.net';
const receiver='5582999999999@s.whatsapp.net';
const text=[
 '🤝 PROPOSTA DE EMPRÉSTIMO',
 '🏠 Clube de origem: Manchester United',
 '♟️ Jogador: Manuel Ugarte',
 '🏟️ Clube de destino: Porto',
 '💶 Valor do empréstimo: €10milhões',
 '🤝 Confirma o empréstimo?'
].join('\n');

function event(){
 const parsed=parseWhatsAppMarketProposal(text)!;
 return {group,messageId:'proposal-message-1',participant:sender,text,parsed,localOnly:true,expectedReceiverJid:receiver};
}
test('confirmed loan creates a stable payload with both WhatsApp participants',()=>{
 const proposal=event();
 const response=marketResponse({group,messageId:'confirmation-1',participant:receiver,proposalMessageId:proposal.messageId,text:'Confirmo',proposalKind:'loan'})!;
 const payload=confirmedLoanRegistration(proposal,response);
 assert.equal(payload.player_name,'Manuel Ugarte');
 assert.equal(payload.origin_club,'Manchester United');
 assert.equal(payload.destination_club,'Porto');
 assert.equal(payload.amount_eur,'10000000');
 assert.equal(payload.proposal_sender_jid,sender);
 assert.equal(payload.confirmer_jid,receiver);
 assert.match(payload.source_event_id,/^[a-f0-9]{64}$/);
 assert.equal(payload.source_event_id,confirmedLoanRegistration(proposal,response).source_event_id);
});
test('unlinked, rejected, incomplete or self-confirmed loans cannot be posted',()=>{
 const proposal=event();
 const withoutReceiver={...proposal,expectedReceiverJid:undefined};
 const positive=marketResponse({group,messageId:'confirm-missing-recipient',participant:receiver,proposalMessageId:proposal.messageId,text:'Confirmo',proposalKind:'loan'})!;
 assert.throws(()=>confirmedLoanRegistration(withoutReceiver,positive),/destinatário/);
 const rejected=marketResponse({group,messageId:'negative-1',participant:receiver,proposalMessageId:proposal.messageId,text:'Não confirmo',proposalKind:'loan'});
 assert.throws(()=>confirmedLoanRegistration(proposal,rejected!),/confirmação/);
 const unlinked=marketResponse({group,messageId:'confirm-2',participant:receiver,text:'Confirmo',proposalKind:'loan'})!;
 assert.throws(()=>confirmedLoanRegistration(proposal,unlinked),/confirmação/);
 const self=marketResponse({group,messageId:'confirm-3',participant:sender,proposalMessageId:proposal.messageId,text:'Confirmo',proposalKind:'loan'})!;
 assert.throws(()=>confirmedLoanRegistration(proposal,self),/participantes diferentes/);
 proposal.parsed.issues.push('Clube desconhecido');
 assert.throws(()=>confirmedLoanRegistration(proposal,marketResponse({group,messageId:'confirm-4',participant:receiver,proposalMessageId:proposal.messageId,text:'Confirmo',proposalKind:'loan'})!),/campos pendentes/);
});
