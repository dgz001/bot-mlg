import type { Pool } from 'pg';
type InboxRow = { id:number; user_id:string; group_id:string; message_id:string; body:string; };
type ApiReply = { error?:string; club?:{name?:string;flag?:string}; balance?:number|string; financial_alert?:string; limits?:Record<string,any>; negotiations?:Array<{id:string;type:string;description:string;value:number|string;created_at:string}>; cancelled?:boolean; negotiation?:{type:string;description:string;value:number|string}; };
const endpoint = process.env.SOMADOR_BOT_API_URL ?? 'https://vitidrbvzxjdscdwblhx.supabase.co/functions/v1/somador-bot-member';
const token = process.env.SOMADOR_BOT_TOKEN;
async function api(phone:string, action:string, negotiationId?:string):Promise<ApiReply>{
  if(!token || token.length<32) throw new Error('Integração Somador ainda não configurada.');
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+token},body:JSON.stringify({phone,action,negotiation_id:negotiationId}),signal:AbortSignal.timeout(12000)});
  const data=await response.json() as ApiReply;
  if(!response.ok) throw new Error(data.error || 'Não foi possível consultar o Somador.');
  return data;
}
const money=(v:unknown)=>Number(v??0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const limitLine=(label:string,used:unknown,max:unknown,remaining:unknown)=>'• '+label+': '+(used??0)+'/'+(max??0)+' utilizados · '+(remaining??0)+' restante(s)';
export async function somadorMemberCommand(pool:Pool,row:InboxRow):Promise<string|null>{
  const raw=row.body.trim();
  const match=raw.match(/^!(saldo|limites|compras|vendas|trocas|emprestimos|empréstimos|punição|punicao|negociacoes|negociações|cancelar)(?:\s+(.*))?$/i);
  if(!match)return null;
  const blocked=await pool.query('SELECT 1 FROM mlg_bot.member_blocks WHERE user_id=$1',[row.user_id]);
  if(blocked.rows.length)return 'Sua conta está bloqueada para comandos do bot. Procure a administração da liga.';
  const command=match[1]!.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const arg=(match[2]??'').trim();
  const identity=await pool.query<{jid:string}>("SELECT jid FROM mlg_bot.wa_identities WHERE user_id=$1 AND jid LIKE '%@s.whatsapp.net' ORDER BY verified_at DESC LIMIT 1",[row.user_id]);
  const jid=identity.rows[0]?.jid;
  if(!jid) return 'Não consegui validar seu número do WhatsApp. Procure a administração para revisar seu vínculo.';
  const phone='+'+jid.slice(0,jid.indexOf('@')).replace(/\D/g,'');
  if(!/^\+55\d{10,13}$/.test(phone)) return 'Número não reconhecido no padrão brasileiro. Procure a administração.';
  if(command==='cancelar'||command==='negociacoes'){
    const result=await api(phone,'negotiations');
    const items=result.negotiations??[];
    if(command==='negociacoes'||!arg){
      if(!items.length)return '📋 Não há negociações ativas vinculadas ao seu clube.';
      const list=items.slice(0,30).map((n,i)=>(i+1)+'. '+n.type.toUpperCase()+' · '+n.description+' · €'+money(n.value)).join('\n');
      return '📋 NEGOCIAÇÕES ATIVAS\n'+list+'\n\nPara cancelar, envie *!cancelar NÚMERO*. O Somador valida novamente o clube e o registro antes de cancelar.';
    }
    if(!/^\d{1,2}$/.test(arg))return 'Formato: !cancelar 1. Consulte !negociacoes para ver a numeração.';
    const selected=items[Number(arg)-1];
    if(!selected)return 'Número inválido ou negociação não está mais ativa. Consulte !negociacoes novamente.';
    const done=await api(phone,'cancel',selected.id);
    if(!done.cancelled)return 'O Somador não confirmou o cancelamento. Atualize !negociacoes e tente novamente.';
    return '✅ NEGOCIAÇÃO CANCELADA\n'+(done.negotiation?.type?.toUpperCase()??selected.type)+' · '+(done.negotiation?.description??selected.description)+'\nValor: €'+money(done.negotiation?.value??selected.value)+'\n\nO saldo e os limites serão recalculados pelo Somador.';
  }
  const data=await api(phone,'summary');
  const club=data.club?.name??'Seu clube';
  const limits=data.limits??{};
  if(command==='saldo')return '💶 SALDO · '+club+'\nSaldo atual: €'+money(data.balance)+(data.financial_alert?'\n⚠️ '+data.financial_alert:'');
  if(command==='punicao')return limits.transfer_banned
    ? '⛔ PUNIÇÃO ATIVA · '+club+'\nMotivo: '+(limits.ban_reason??'Não informado')+'\nDesde: '+(limits.ban_created_at??'—')
    : '✅ '+club+': nenhuma punição de transferências ativa.';
  const rows=command==='limites'
    ? [limitLine('Compras',limits.purchases_used,limits.purchases_limit,limits.purchases_available_including_swap_conversion),limitLine('Vendas',limits.sales_used,limits.sales_limit,limits.sales_remaining),limitLine('Trocas',limits.swaps_used,limits.swaps_limit,limits.swaps_remaining),limitLine('Empréstimos',limits.loans_used,limits.loans_limit,limits.loans_remaining)]
    : command==='compras'?[limitLine('Compras',limits.purchases_used,limits.purchases_limit,limits.purchases_available_including_swap_conversion)]
    : command==='vendas'?[limitLine('Vendas',limits.sales_used,limits.sales_limit,limits.sales_remaining)]
    : command==='trocas'?[limitLine('Trocas',limits.swaps_used,limits.swaps_limit,limits.swaps_remaining)]
    : [limitLine('Empréstimos',limits.loans_used,limits.loans_limit,limits.loans_remaining)];
  return '📊 '+(command==='limites'?'LIMITES DE TRANSFERÊNCIA':command.toUpperCase())+' · '+club+'\n'+rows.join('\n')+(limits.transfer_banned?'\n\n⛔ PUNIÇÃO ATIVA: '+(limits.ban_reason??'consulte a administração'):'');
}
