import type { Pool } from 'pg';

type InboxRow = {
  id: number;
  user_id: string;
  group_id: string;
  message_id: string;
  body: string;
  display_name?: string | null;
};
type Negotiation = {
  id: string;
  type: string;
  description: string;
  value: number | string;
  created_at: string;
};
type ApiReply = {
  error?: string;
  club?: { name?: string; flag?: string };
  balance?: number | string;
  financial_alert?: string;
  limits?: Record<string, unknown>;
  negotiations?: Negotiation[];
  cancelled?: boolean;
  negotiation?: Negotiation;
};

const endpoint =
  process.env.SOMADOR_BOT_API_URL ??
  'https://vitidrbvzxjdscdwblhx.supabase.co/functions/v1/somador-bot-member';
const token = process.env.SOMADOR_BOT_TOKEN;

export function normalizeSomadorMemberName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function displayName(value: string | null | undefined): string {
  return (value ?? '').replace(/^~+/, '').trim().slice(0, 60) || 'participante';
}

async function api(
  memberName: string,
  memberId: string,
  action: string,
  negotiationId?: string,
): Promise<ApiReply> {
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
      member_name: memberName,
      member_id: memberId,
      action,
      negotiation_id: negotiationId,
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const data = (await response.json().catch(() => ({}))) as ApiReply;
  if (!response.ok) {
    throw new Error(data.error || 'Não foi possível consultar o Somador.');
  }
  return data;
}

const money = (value: unknown): string => {
  const amount = Number(value ?? 0);
  return (Number.isFinite(amount) ? amount : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

const limitLine = (
  label: string,
  used: unknown,
  max: unknown,
  remaining: unknown,
): string =>
  '• ' +
  label +
  ': ' +
  (used ?? 0) +
  '/' +
  (max ?? 0) +
  ' utilizados · ' +
  (remaining ?? 0) +
  ' restante(s)';

const helpText =
  '🤖 *COMANDOS DO SOMADOR MLG*\\n' +
  '• !saldo — consultar o saldo do seu clube\\n' +
  '• !limites — consultar todos os limites\\n' +
  '• !compras — limite de compras\\n' +
  '• !vendas — limite de vendas\\n' +
  '• !trocas — limite de trocas\\n' +
  '• !emprestimos — limite de empréstimos\\n' +
  '• !punição — consultar punição ativa\\n' +
  '• !negociacoes — listar suas negociações ativas\\n' +
  '• !cancelar — mostrar a lista para cancelamento\\n' +
  '• !cancelar 2 — cancelar a negociação número 2\\n\\n' +
  'As consultas mostram apenas os dados do seu próprio clube.';

export async function somadorMemberCommand(
  pool: Pool,
  row: InboxRow,
): Promise<string | null> {
  const raw = row.body.trim();
  const match = raw.match(
    /^!(saldo|limites|compras|vendas|trocas|emprestimos|empréstimos|punição|punicao|negociacoes|negociações|cancelar|ajuda)(?:\s+(.*))?$/i,
  );
  if (!match) return null;

  const blocked = await pool.query(
    'SELECT 1 FROM mlg_bot.member_blocks WHERE user_id=$1',
    [row.user_id],
  );
  if (blocked.rows.length) {
    return 'Sua conta está bloqueada para comandos do bot. Procure a administração da liga.';
  }

  const command = match[1]!
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const argument = (match[2] ?? '').trim();
  const name = displayName(row.display_name);
  const greeting = '👋 Olá, ' + name + '!\\n';
  const normalizedName = normalizeSomadorMemberName(name);
  if (!normalizedName) {
    return 'Não consegui identificar seu nome de perfil do WhatsApp. Procure a administração.';
  }
  if (command === 'ajuda') return greeting + helpText;

  if (command === 'cancelar' || command === 'negociacoes') {
    const result = await api(name, row.user_id, 'negotiations');
    const items = result.negotiations ?? [];
    if (command === 'negociacoes' || !argument) {
      if (!items.length) {
        return greeting + '📋 Não há negociações ativas vinculadas ao seu clube.';
      }
      const list = items
        .slice(0, 30)
        .map(
          (negotiation, index) =>
            (index + 1) +
            '. ' +
            negotiation.type.toUpperCase() +
            ' · ' +
            negotiation.description +
            ' · €' +
            money(negotiation.value),
        )
        .join('\\n');
      return (
        greeting +
        '📋 *NEGOCIAÇÕES ATIVAS*\\n' +
        list +
        '\\n\\nPara cancelar, envie *!cancelar NÚMERO*. O Somador valida novamente o clube e a negociação antes de cancelar.'
      );
    }
    if (!/^\d{1,2}$/.test(argument)) {
      return greeting + 'Formato: !cancelar 1. Consulte !negociacoes para ver a numeração.';
    }
    const selected = items[Number(argument) - 1];
    if (!selected) {
      return greeting + 'Número inválido ou negociação não está mais ativa. Consulte !negociacoes novamente.';
    }
    const done = await api(name, row.user_id, 'cancel', selected.id);
    if (!done.cancelled) {
      return greeting + 'O Somador não confirmou o cancelamento. Atualize !negociacoes e tente novamente.';
    }
    return (
      greeting +
      '✅ *NEGOCIAÇÃO CANCELADA*\\n' +
      (done.negotiation?.type?.toUpperCase() ?? selected.type) +
      ' · ' +
      (done.negotiation?.description ?? selected.description) +
      '\\nValor: €' +
      money(done.negotiation?.value ?? selected.value) +
      '\\n\\nO saldo e os limites serão recalculados pelo Somador.'
    );
  }

  const data = await api(name, row.user_id, 'summary');
  const club = data.club?.name ?? 'Seu clube';
  const limits = data.limits ?? {};
  if (command === 'saldo') {
    return (
      greeting +
      '💶 *SALDO · ' +
      club +
      '*\\nSaldo atual: €' +
      money(data.balance) +
      (data.financial_alert ? '\\n⚠️ ' + data.financial_alert : '')
    );
  }
  if (command === 'punicao') {
    return limits.transfer_banned
      ? greeting +
          '⛔ *PUNIÇÃO ATIVA · ' +
          club +
          '*\\nMotivo: ' +
          String(limits.ban_reason ?? 'Não informado') +
          '\\nDesde: ' +
          String(limits.ban_created_at ?? '—')
      : greeting + '✅ ' + club + ': nenhuma punição de transferências ativa.';
  }

  const rows =
    command === 'limites'
      ? [
          limitLine(
            'Compras',
            limits.purchases_used,
            limits.purchases_limit,
            limits.purchases_available_including_swap_conversion,
          ),
          limitLine('Vendas', limits.sales_used, limits.sales_limit, limits.sales_remaining),
          limitLine('Trocas', limits.swaps_used, limits.swaps_limit, limits.swaps_remaining),
          limitLine('Empréstimos', limits.loans_used, limits.loans_limit, limits.loans_remaining),
        ]
      : command === 'compras'
        ? [
            limitLine(
              'Compras',
              limits.purchases_used,
              limits.purchases_limit,
              limits.purchases_available_including_swap_conversion,
            ),
          ]
        : command === 'vendas'
          ? [limitLine('Vendas', limits.sales_used, limits.sales_limit, limits.sales_remaining)]
          : command === 'trocas'
            ? [limitLine('Trocas', limits.swaps_used, limits.swaps_limit, limits.swaps_remaining)]
            : [limitLine('Empréstimos', limits.loans_used, limits.loans_limit, limits.loans_remaining)];

  return (
    greeting +
    '📊 *' +
    (command === 'limites' ? 'LIMITES DE TRANSFERÊNCIA' : command.toUpperCase()) +
    ' · ' +
    club +
    '*\\n' +
    rows.join('\\n') +
    (limits.transfer_banned
      ? '\\n\\n⛔ PUNIÇÃO ATIVA: ' + String(limits.ban_reason ?? 'consulte a administração')
      : '')
  );
}
