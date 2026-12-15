import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import {
  formatSomadorRoster,
  formatNegotiations,
  getSomadorChannel,
  isSomadorChannelSubject,
  somadorMemberCommand,
} from '../src/infra/somador-member.ts';

const roster = [
  ['PORTO', 'Vinícius Eduardo'],
  ['JUVENTUS', 'Amério'],
  ['MANCHESTER CITY', 'Ricardo Barbosa😎'],
  ['NEWCASTLE', 'Natan'],
  ['BORUSSIA DORTMUND', 'Fernando Galdino'],
  ['INTERNAZIONALE', 'Gs'],
  ['LIVERPOOL', 'maikon'],
  ['BAYER LEVERKUSEN', 'Ronald Rafael'],
  ['CHELSEA', 'S.Santos'],
  ['TOTTENHAM', 'Vinicius'],
  ['NAPOLI', 'Eduardo⚡'],
  ['BAYERN MÜNCHEN', 'M.'],
  ['GALATASARAY', 'José'],
  ['BENFICA', 'Anderson Efootball'],
  ['MILAN', 'Guilherme Oliveira'],
  ['ASTON VILLA', 'A.L.S'],
  ['MANCHESTER UNITED', 'Rafa Santos 👻'],
  ['ATLÉTICO DE MADRID', 'Vinicius Da Silva'],
  ['BARCELONA', 'D. Lukas.s'],
  ['BRIGHTON', 'Enio'],
  ['REAL MADRID', 'Guilherme Vieira'],
  ['PSG', 'NILSINHO SOUSA 🐊 JnStore'],
  ['ROMA', 'Arthur'],
  ['BEŞIKTAS', 'Rodrigo Nascimento'],
  ['ARSENAL', 'Biel⚽️'],
  ['OLYMPIQUE DE MARSEILLE', 'Van Pereira'],
] as const;

const baseRow = {
  id: 1,
  user_id: 'member-user-id',
  group_id: 'resenha@g.us',
  group_subject: 'Resenha',
  message_id: 'message-1',
  display_name: 'Vinícius Eduardo',
};

function makePool(options: { snapshot?: string[]; admin?: boolean } = {}): Pool {
  return {
    query: async (sql: string) => {
      if (sql.includes('SELECT 1 FROM mlg_bot.member_blocks')) return { rows: [] };
      if (sql.includes('FROM mlg_bot.admins a')) return { rows: options.admin ? [{}] : [] };
      if (sql.includes('SELECT negotiation_ids')) {
        return { rows: options.snapshot ? [{ negotiation_ids: options.snapshot }] : [] };
      }
      return { rows: [] };
    },
  } as unknown as Pool;
}

async function withSomadorApi<T>(
  handler: (payload: Record<string, unknown>) => Record<string, unknown>,
  action: () => Promise<T>,
): Promise<T> {
  const originalFetch = globalThis.fetch;
  const originalToken = process.env.SOMADOR_BOT_TOKEN;
  process.env.SOMADOR_BOT_TOKEN = 'test-somador-token-with-at-least-32-characters';
  globalThis.fetch = async (_input: string | URL | Request, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const body = handler(payload);
    return new Response(JSON.stringify(body), {
      status: 'error' in body ? 409 : 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    return await action();
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.SOMADOR_BOT_TOKEN;
    else process.env.SOMADOR_BOT_TOKEN = originalToken;
  }
}

const summary = {
  registered: true,
  club: { name: 'PORTO' },
  balance: 125,
  limits: {
    purchases_used: 1,
    purchases_available_including_swap_conversion: 2,
    sales_used: 0,
    sales_limit: 3,
    sales_remaining: 3,
    swaps_used: 1,
    swaps_limit: 2,
    swaps_remaining: 1,
    loans_used: 0,
    loans_limit: 2,
    loans_remaining: 2,
    transfer_banned: false,
  },
};
const negotiation = {
  id: '00000000-0000-4000-8000-000000000001',
  type: 'compra',
  description: 'Atacante',
  value: 20,
  created_at: '2026-12-14T10:00:00Z',
};

test('reconhece apenas Resenha e Administração Bot, ignorando acentos e sufixos', () => {
  assert.equal(getSomadorChannel('Resenha'), 'resenha');
  assert.equal(getSomadorChannel('Resenha DMC Star'), 'resenha');
  assert.equal(getSomadorChannel('Resenha - geral'), null);
  assert.equal(getSomadorChannel('Administração Bot'), 'administracao-bot');
  assert.equal(getSomadorChannel('Administração Bot DMC Star'), 'administracao-bot');
  assert.equal(getSomadorChannel('Administração Bot geral'), null);
  assert.equal(getSomadorChannel('Geral MLG'), null);
  assert.equal(isSomadorChannelSubject('Administração Bot - DMC Star'), true);
  assert.equal(isSomadorChannelSubject('Geral MLG'), false);
});

test('lista do Somador apresenta os 26 clubes e seus responsáveis por número', () => {
  const message = formatSomadorRoster(
    roster.map(([club_name, whatsapp_name], index) => ({
      roster_order: index + 1,
      club_name,
      whatsapp_name,
    })),
    'Vinícius Eduardo',
  );

  assert.equal((message.match(/^\d+\./gm) ?? []).length, 26);
  assert.match(message, /1\. PORTO — Vinícius Eduardo/);
  assert.match(message, /19\. BARCELONA — D\. Lukas\.s/);
  assert.match(message, /26\. OLYMPIQUE DE MARSEILLE — Van Pereira/);
  assert.match(message, /!sou 1/);
});

test('lista de negociações mantém a numeração e informa a validade da seleção', () => {
  const message = formatNegotiations('Vinícius', 'PORTO', [
    { ...negotiation, id: 'neg-1' },
    { ...negotiation, id: 'neg-2', type: 'venda', description: 'Zagueiro', value: 15 },
  ]);

  assert.match(message, /1\. COMPRA · Atacante/);
  assert.match(message, /2\. VENDA · Zagueiro/);
  assert.match(message, /5 minutos/);
});

test('bloqueia comandos Somador fora dos dois canais autorizados sem chamar API', async () => {
  let queryCount = 0;
  const pool = {
    query: async () => {
      queryCount++;
      return { rows: [] };
    },
  } as unknown as Pool;
  const response = await somadorMemberCommand(pool, {
    ...baseRow,
    group_subject: 'Geral MLG',
    body: '!saldo',
  });

  assert.match(response ?? '', /somente nos grupos \\*?Resenha\\*? e \\*?Administração Bot\\*?/);
  assert.equal(queryCount, 0);
});

test('correção administrativa é recusada no Resenha', async () => {
  const response = await somadorMemberCommand(makePool({ admin: true }), {
    ...baseRow,
    body: '!corrigir 1 @membro',
    mentioned_user_id: 'other-user-id',
  });

  assert.match(response ?? '', /somente no grupo \\*?Administração Bot\\*?/);
});

test('!ajuda responde cordialmente e lista os comandos', async () => {
  const response = await somadorMemberCommand(makePool(), {
    ...baseRow,
    body: '!ajuda',
  });

  assert.match(response ?? '', /Olá, Vinícius Eduardo!/);
  assert.match(response ?? '', /!sou 1/);
  assert.match(response ?? '', /!saldo/);
  assert.match(response ?? '', /!limites/);
  assert.match(response ?? '', /!negociacoes/);
  assert.match(response ?? '', /!cancelar 2/);
  assert.match(response ?? '', /ADM/);
});

test('!somador mostra o clube vinculado e !sou 1 cadastra a conta', async () => {
  await withSomadorApi((payload) => {
    if (payload.action === 'status') return summary;
    if (payload.action === 'claim') return { claimed: true, club: { name: 'PORTO' } };
    return {};
  }, async () => {
    const menu = await somadorMemberCommand(makePool(), { ...baseRow, body: '!somador' });
    assert.match(menu ?? '', /Seu clube cadastrado é \*PORTO\*/);

    const claim = await somadorMemberCommand(makePool(), { ...baseRow, body: '!sou 1' });
    assert.match(claim ?? '', /Cadastro concluído/);
    assert.match(claim ?? '', /\*PORTO\*/);
  });
});

test('todos os comandos de leitura devolvem dados do clube correto', async () => {
  const commands = [
    ['!saldo', /Saldo atual: €125/],
    ['!limites', /LIMITES DE TRANSFERÊNCIA/],
    ['!compras', /COMPRAS/],
    ['!vendas', /VENDAS/],
    ['!trocas', /TROCAS/],
    ['!emprestimos', /EMPRESTIMOS/],
    ['!punição', /nenhuma punição/],
  ] as const;

  await withSomadorApi((payload) => {
    if (payload.action === 'status') return summary;
    if (payload.action === 'summary') return summary;
    return {};
  }, async () => {
    for (const [command, expected] of commands) {
      const response = await somadorMemberCommand(makePool(), { ...baseRow, body: command });
      assert.match(response ?? '', /PORTO/);
      assert.match(response ?? '', expected, command);
    }
  });
});

test('negociações e cancelamento usam o item numerado apresentado ao membro', async () => {
  const calls: string[] = [];
  await withSomadorApi((payload) => {
    calls.push(String(payload.action));
    if (payload.action === 'status') return summary;
    if (payload.action === 'negotiations') return { negotiations: [negotiation] };
    if (payload.action === 'cancel') {
      return {
        cancelled: true,
        negotiation: {
          ...negotiation,
          cancelled_via: 'whatsapp',
          cancelled_by_label: 'Técnico do clube: Vinícius Eduardo (via WhatsApp)',
        },
      };
    }
    return {};
  }, async () => {
    const list = await somadorMemberCommand(makePool(), { ...baseRow, body: '!negociacoes' });
    assert.match(list ?? '', /1\. COMPRA · Atacante/);
    assert.match(list ?? '', /5 minutos/);

    const cancel = await somadorMemberCommand(
      makePool({ snapshot: [negotiation.id] }),
      { ...baseRow, body: '!cancelar 1' },
    );
    assert.match(cancel ?? '', /NEGOCIAÇÃO CANCELADA/);
    assert.match(cancel ?? '', /Técnico do clube: Vinícius Eduardo \(via WhatsApp\)/);
  });
  assert.deepEqual(calls, ['status', 'negotiations', 'status', 'negotiations', 'cancel']);
});

test('consultas também funcionam no canal Administração Bot', async () => {
  await withSomadorApi((payload) => {
    if (payload.action === 'status' || payload.action === 'summary') return summary;
    return {};
  }, async () => {
    const response = await somadorMemberCommand(makePool(), {
      ...baseRow,
      group_id: 'administracao-bot@g.us',
      group_subject: 'Administração Bot | DMC Star',
      body: '!saldo',
    });
    assert.match(response ?? '', /Saldo atual: €125/);
  });
});

test('!corrigir exige ADM oficial, menção real e canal Administração Bot', async () => {
  await withSomadorApi((payload) => {
    if (payload.action === 'correct') return { corrected: true, club: { name: 'PORTO' } };
    return {};
  }, async () => {
    const response = await somadorMemberCommand(makePool({ admin: true }), {
      ...baseRow,
      group_id: 'administracao-bot@g.us',
      group_subject: 'Administração Bot - DMC Star',
      body: '!corrigir 1 @membro',
      mentioned_user_id: 'other-user-id',
    });

    assert.match(response ?? '', /Vínculo corrigido/);
    assert.match(response ?? '', /PORTO/);
  });
});

test('recusa correção no Administração Bot quando o backend não reconhece ADM', async () => {
  await withSomadorApi(() => ({
    error: 'Somente os três ADMs oficiais do Somador podem corrigir vínculos.',
  }), async () => {
    const response = await somadorMemberCommand(makePool(), {
      ...baseRow,
      group_id: 'administracao-bot@g.us',
      group_subject: 'Administração Bot',
      body: '!corrigir 1 @membro',
      mentioned_user_id: 'other-user-id',
    });
    assert.match(response ?? '', /três ADMs oficiais/);
  });
});

test('mensagens fora dos comandos do Somador seguem para o fluxo normal', async () => {
  const pool = {
    query: async () => {
      throw new Error('Não deveria consultar o banco para texto comum');
    },
  } as unknown as Pool;
  const response = await somadorMemberCommand(pool, {
    ...baseRow,
    body: 'Bom dia, pessoal!',
  });

  assert.equal(response, null);
});
