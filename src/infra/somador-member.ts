import type { Pool } from 'pg';

type InboxRow = {
  id: number;
  user_id: string;
  group_id: string;
  group_subject?: string | null;
  message_id: string;
  body: string;
  mentioned_user_id?: string | null;
  display_name?: string | null;
};
type RosterItem = {
  roster_order: number;
  whatsapp_name: string;
  club_name: string;
  available?: boolean;
};
export type Negotiation = {
  id: string;
  type: string;
  description: string;
  value: number | string;
  created_at: string;
};
type ApiReply = {
  error?: string;
  registered?: boolean;
  claimed?: boolean;
  existing?: boolean;
  roster?: RosterItem[];
  club?: { name?: string; flag?: string };
  balance?: number | string;
  financial_alert?: string;
  limits?: Record<string, unknown>;
  negotiations?: Negotiation[];
  cancelled?: boolean;
  corrected?: boolean;
  negotiation?: Negotiation & { cancelled_by_label?: string | null; cancelled_via?: string | null };
  member?: { name?: string; is_admin?: boolean };
};

const endpoint =
  process.env.SOMADOR_BOT_API_URL ??
  'https://vitidrbvzxjdscdwblhx.supabase.co/functions/v1/somador-bot-member';


async function api(
  memberId: string,
  action: string,
  rosterNumber?: number,
  negotiationId?: string,
  targetMemberId?: string,
  actorIsAdmin = false,
  actorName?: string,
): Promise<ApiReply> {
  const token = process.env.SOMADOR_BOT_TOKEN;
  if (!token || token.length < 32) {
    throw new Error('Integração do Somador ainda não configurada.');
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + token,
    },
    body: JSON.stringify({
      member_id: memberId,
      action,
      roster_number: rosterNumber,
      negotiation_id: negotiationId,
      target_member_id: targetMemberId,
      actor_is_admin: actorIsAdmin,
      actor_name: actorName,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const data = (await response.json().catch(() => ({}))) as ApiReply;
  if (!response.ok) throw new Error(data.error || 'Não foi possível consultar o Somador.');
  return data;
}

export type SomadorChannel = 'resenha' | 'administracao-bot';

export function getSomadorChannel(subject: string | null | undefined): SomadorChannel | null {
  const normalized = (subject ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  if (normalized === 'resenha' || normalized === 'resenha dmc star') return 'resenha';
  if (normalized === 'administracao bot' || normalized === 'administracao bot dmc star') {
    return 'administracao-bot';
  }
  return null;
}

export function isSomadorChannelSubject(subject: string | null | undefined): boolean {
  return getSomadorChannel(subject) !== null;
}

function displayName(value: string | null | undefined): string {
  return (value ?? '').replace(/^~+/, '').trim().slice(0, 60) || 'participante';
}
function hello(name: string): string {
  return '👋 Olá, ' + name + '!\n';
}
export function formatSomadorRoster(items: RosterItem[], name: string): string {
  const list = items.map((item) =>
    item.roster_order + '. ' + item.club_name + ' — ' + item.whatsapp_name + (item.available === false ? ' · já vinculado' : ' · disponível')
  ).join('\n');
  return hello(name) +
    'Para liberar suas consultas, escolha o clube que você comanda.\n\n' +
    '*LISTA DE CLUBES MLG*\n' + list +
    '\n\nResponda no formato *!sou NÚMERO*.\nExemplo: *!sou 1* para selecionar Porto.\n' +
    'Essa escolha será vinculada à sua conta do WhatsApp e não precisará ser repetida.';
}
const money = (value: unknown): string => {
  const amount = Number(value ?? 0);
  return (Number.isFinite(amount) ? amount : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};
const limitLine = (label: string, used: unknown, max: unknown, remaining: unknown): string =>
  '• ' + label + ': ' + (used ?? 0) + '/' + (max ?? 0) +
  ' utilizados · ' + (remaining ?? 0) + ' restante(s)';

const helpText =
  '🤖 *COMANDOS DO SOMADOR MLG*\n' +
  '• !somador — abrir o menu do Somador\n' +
  '• !sou 1 — cadastrar o clube escolhido na primeira utilização\n' +
  '• !saldo — consultar o saldo do seu clube\n' +
  '• !limites — consultar todos os limites\n' +
  '• !compras — limite de compras\n' +
  '• !vendas — limite de vendas\n' +
  '• !trocas — limite de trocas\n' +
  '• !emprestimos — limite de empréstimos\n' +
  '• !punição — consultar punição ativa\n' +
  '• !negociacoes — listar suas negociações ativas\n' +
  '• !cancelar — mostrar a lista para cancelamento\n' +
  '• !cancelar 2 — cancelar a negociação número 2\n' +
  '• !ajuda — mostrar esta lista\n' +
  '• !corrigir 1 @membro — corrigir um vínculo (ADM)\n\n' +
  'As consultas mostram somente os dados do clube vinculado à sua conta.';

export type NegotiationListStore = {
  isBlocked(userId: string): Promise<boolean>;
  remember(userId: string, groupId: string, ids: string[], ttlMs: number): Promise<void>;
  get(userId: string, groupId: string): Promise<string[] | null>;
  clear(userId: string, groupId: string): Promise<void>;
};

async function rememberNegotiationList(
  pool: Pool | null,
  row: InboxRow,
  items: Negotiation[],
  store?: NegotiationListStore,
): Promise<void> {
  const ids = items.slice(0, 30).map((item) => item.id);
  if (store) {
    await store.remember(row.user_id, row.group_id, ids, 5 * 60 * 1000);
    return;
  }
  if (!pool) throw new Error('Negotiation list storage is unavailable.');
  await pool.query(
    `INSERT INTO mlg_bot.somador_negotiation_lists
      (user_id, group_id, negotiation_ids, updated_at, expires_at)
     VALUES ($1, $2, $3::jsonb, now(), now() + interval '5 minutes')
     ON CONFLICT (user_id, group_id) DO UPDATE
       SET negotiation_ids=EXCLUDED.negotiation_ids,
           updated_at=now(),
           expires_at=EXCLUDED.expires_at`,
    [row.user_id, row.group_id, JSON.stringify(ids)],
  );
}

export function formatNegotiations(name: string, clubName: string, items: Negotiation[], note = ''): string {
  if (!items.length) {
    return hello(name) + (note ? note + '\n' : '') +
      '📋 Não há negociações ativas vinculadas ao seu clube.';
  }
  const list = items.slice(0, 30).map((negotiation, index) =>
    (index + 1) + '. ' + negotiation.type.toUpperCase() + ' · ' +
    negotiation.description + ' · €' + money(negotiation.value)
  ).join('\n');
  return hello(name) + (note ? note + '\n' : '') +
    '📋 *NEGOCIAÇÕES ATIVAS · ' + clubName + '*\n' + list +
    '\n\nPara cancelar, envie *!cancelar NÚMERO*. A seleção vale por 5 minutos.';
}

export async function somadorMemberCommand(
  pool: Pool | null,
  row: InboxRow,
  store?: NegotiationListStore,
): Promise<string | null> {
  const raw = row.body.trim();
  const match = raw.match(
    /^!(somador|sou|corrigir|saldo|limites|compras|vendas|trocas|emprestimos|empréstimos|punição|punicao|negociacoes|negociações|cancelar|ajuda)(?:\s+(.*))?$/i,
  );
  if (!match) return null;

  const channel = getSomadorChannel(row.group_subject);
  const name = displayName(row.display_name);
  if (!channel) {
    return hello(name) + 'Os comandos do Somador estão disponíveis somente nos grupos *Resenha* e *Administração Bot*.';
  }

  const isBlocked = store
    ? await store.isBlocked(row.user_id)
    : pool
      ? (await pool.query('SELECT 1 FROM mlg_bot.member_blocks WHERE user_id=$1', [row.user_id])).rows.length > 0
      : false;
  if (isBlocked) {
    return 'Sua conta está bloqueada para comandos do bot. Procure a administração da liga.';
  }

  const command = match[1]!.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const argument = (match[2] ?? '').trim();

  if (command === 'ajuda') return hello(name) + helpText;

  if (command === 'corrigir') {
    if (channel !== 'administracao-bot') {
      return hello(name) + 'A correção de cadastros é permitida somente no grupo *Administração Bot*.';
    }
    const correction = argument.match(/^(\d{1,2})(?:\s+@\S+)?$/);\n    if (!correction || Number(correction[1]) < 1 || Number(correction[1]) > 26) {
      return hello(name) + 'Formato: !corrigir NÚMERO @membro. Exemplo: !corrigir 1 @pessoa.';
    }
    if (!row.mentioned_user_id) {
      return hello(name) + 'Mencione a pessoa cujo vínculo será corrigido. Nenhum cadastro foi alterado.';
    }
    let result: ApiReply;
    try {
      result = await api(row.user_id, 'correct', Number(correction[1]), undefined, row.mentioned_user_id, true, name);
    } catch (error) {
      return hello(name) + (error instanceof Error ? error.message : 'Não foi possível corrigir o vínculo.');
    }
    if (!result.corrected || !result.club?.name) {
      return hello(name) + (result.error ?? 'Sua conta precisa estar vinculada a um dos três ADMs oficiais para corrigir cadastros.');
    }
    return hello(name) + '✅ Vínculo corrigido: *' + result.club.name +
      '* agora está associado à conta mencionada. A alteração ficou registrada na auditoria.';
  }

  if (command === 'sou') {
    if (!/^\d{1,2}$/.test(argument) || Number(argument) < 1 || Number(argument) > 26) {
      const result = await api(row.user_id, 'roster');
      return formatSomadorRoster(result.roster ?? [], name);
    }
    let result: ApiReply;
    try {
      result = await api(row.user_id, 'claim', Number(argument));
    } catch (error) {
      return hello(name) + (error instanceof Error ? error.message : 'Não consegui concluir a seleção. Procure a administração.');
    }
    if (!result.claimed || !result.club?.name) {
      return hello(name) + 'Não consegui concluir a seleção. Confira o número e tente novamente.';
    }
    return hello(name) + '✅ Cadastro concluído! Sua conta agora está vinculada ao *' +
      result.club.name + '*.\n\n' + helpText;
  }

  const state = await api(row.user_id, 'status');
  if (!state.registered) {
    const roster = state.roster?.length ? state.roster : (await api(row.user_id, 'roster')).roster ?? [];
    return formatSomadorRoster(roster, name);
  }

  const clubName = state.club?.name ?? 'Seu clube';
  if (command === 'somador') return hello(name) + 'Seu clube cadastrado é *' + clubName + '*.' +
    '\n\n' + helpText;
  if (command === 'negociacoes' || (command === 'cancelar' && !argument)) {
    const result = await api(row.user_id, 'negotiations');
    const items = result.negotiations ?? [];
    await rememberNegotiationList(pool, row, items, store);
    return formatNegotiations(name, clubName, items);
  }

  if (command === 'cancelar') {
    if (!/^\d{1,2}$/.test(argument) || Number(argument) < 1 || Number(argument) > 30) {
      return hello(name) + 'Formato: !cancelar 1. Consulte !negociacoes para ver a numeração.';
    }

    const snapshot = store
      ? await store.get(row.user_id, row.group_id)
      : pool
        ? (await pool.query<{ negotiation_ids: string[] }>(
            `SELECT negotiation_ids
             FROM mlg_bot.somador_negotiation_lists
             WHERE user_id=$1 AND group_id=$2 AND expires_at>now()`,
            [row.user_id, row.group_id],
          )).rows[0]?.negotiation_ids ?? null
        : null;
    const selectedId = snapshot?.[Number(argument) - 1];
    if (!selectedId) {
      const refreshed = await api(row.user_id, 'negotiations');
      const items = refreshed.negotiations ?? [];
      await rememberNegotiationList(pool, row, items);
      return formatNegotiations(
        name,
        clubName,
        items,
        'A lista anterior não estava disponível ou expirou. Não cancelei nada; selecione novamente.',
      );
    }

    const fresh = await api(row.user_id, 'negotiations');
    const currentSelection = (fresh.negotiations ?? []).find((item) => item.id === selectedId);
    if (!currentSelection) {
      const items = fresh.negotiations ?? [];
      await rememberNegotiationList(pool, row, items);
      return formatNegotiations(
        name,
        clubName,
        items,
        'A negociação selecionada mudou ou já não está ativa. Não cancelei outro item; confira a lista atualizada.',
      );
    }

    const done = await api(row.user_id, 'cancel', undefined, selectedId);
    if (store) {
      await store.clear(row.user_id, row.group_id);
    } else if (pool) {
      await pool.query(
        `UPDATE mlg_bot.somador_negotiation_lists
         SET negotiation_ids='[]'::jsonb, updated_at=now(), expires_at=now()
         WHERE user_id=$1 AND group_id=$2`,
        [row.user_id, row.group_id],
      );
    }
    if (!done.cancelled) {
      return hello(name) + 'O Somador não confirmou o cancelamento. Consulte !negociacoes para atualizar a lista.';
    }
    return hello(name) + '✅ *NEGOCIAÇÃO CANCELADA*\n' +
      (done.negotiation?.type?.toUpperCase() ?? currentSelection.type) + ' · ' +
      (done.negotiation?.description ?? currentSelection.description) +
      '\nValor: €' + money(done.negotiation?.value ?? currentSelection.value) +
      (done.negotiation?.cancelled_by_label
        ? '\nResponsável: ' + done.negotiation.cancelled_by_label
        : '\nCancelada pelo técnico do clube via WhatsApp.') +
      '\n\nO saldo e os limites serão recalculados pelo Somador.';
  }

  const data = await api(row.user_id, 'summary');
  const limits = data.limits ?? {};
  if (command === 'saldo') {
    return hello(name) + '💶 *SALDO · ' + clubName + '*\nSaldo atual: €' +
      money(data.balance) + (data.financial_alert ? '\n⚠️ ' + data.financial_alert : '');
  }
  if (command === 'punicao') {
    return limits.transfer_banned
      ? hello(name) + '⛔ *PUNIÇÃO ATIVA · ' + clubName + '*\nMotivo: ' +
          String(limits.ban_reason ?? 'Não informado') + '\nDesde: ' +
          String(limits.ban_created_at ?? '—')
      : hello(name) + '✅ ' + clubName + ': nenhuma punição de transferências ativa.';
  }

  const rows = command === 'limites'
    ? [
        limitLine('Compras', limits.purchases_used, Number(limits.purchases_used ?? 0) + Number(limits.purchases_available_including_swap_conversion ?? 0), limits.purchases_available_including_swap_conversion),
        limitLine('Vendas', limits.sales_used, limits.sales_limit, limits.sales_remaining),
        limitLine('Trocas', limits.swaps_used, limits.swaps_limit, limits.swaps_remaining),
        limitLine('Empréstimos', limits.loans_used, limits.loans_limit, limits.loans_remaining),
      ]
    : command === 'compras'
      ? [limitLine('Compras', limits.purchases_used, Number(limits.purchases_used ?? 0) + Number(limits.purchases_available_including_swap_conversion ?? 0), limits.purchases_available_including_swap_conversion)]
      : command === 'vendas'
        ? [limitLine('Vendas', limits.sales_used, limits.sales_limit, limits.sales_remaining)]
        : command === 'trocas'
          ? [limitLine('Trocas', limits.swaps_used, limits.swaps_limit, limits.swaps_remaining)]
          : [limitLine('Empréstimos', limits.loans_used, limits.loans_limit, limits.loans_remaining)];

  return hello(name) + '📊 *' +
    (command === 'limites' ? 'LIMITES DE TRANSFERÊNCIA' : command.toUpperCase()) +
    ' · ' + clubName + '*\n' + rows.join('\n') +
    (limits.transfer_banned ? '\n\n⛔ PUNIÇÃO ATIVA: ' +
      String(limits.ban_reason ?? 'consulte a administração') : '');
}
