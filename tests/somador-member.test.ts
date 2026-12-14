import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import {
  formatSomadorRoster,
  formatNegotiations,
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
    { id: 'neg-1', type: 'compra', description: 'Atacante', value: 20, created_at: '2026-12-14' },
    { id: 'neg-2', type: 'venda', description: 'Zagueiro', value: 15, created_at: '2026-12-14' },
  ]);

  assert.match(message, /1\\. COMPRA · Atacante/);
  assert.match(message, /2\\. VENDA · Zagueiro/);
  assert.match(message, /5 minutos/);
});

test('!ajuda responde cordialmente e lista consultas e cadastro do Somador', async () => {
  const pool = {
    query: async () => ({ rows: [] }),
  } as unknown as Pool;
  const response = await somadorMemberCommand(pool, {
    id: 1,
    user_id: 'test-user',
    group_id: 'test@g.us',
    message_id: 'help-1',
    body: '!ajuda',
    display_name: '~Vinícius Eduardo',
  });

  assert.ok(response);
  assert.match(response, /Olá, Vinícius Eduardo!/);
  assert.match(response, /!sou 1/);
  assert.match(response, /!saldo/);
  assert.match(response, /!limites/);
  assert.match(response, /!negociacoes/);
  assert.match(response, /!cancelar 2/);
  assert.match(response, /ADM/);
});

test('!corrigir exige menção real antes de consultar ou alterar vínculo', async () => {
  let queryCount = 0;
  const pool = {
    query: async () => {
      queryCount++;
      return { rows: [] };
    },
  } as unknown as Pool;
  const response = await somadorMemberCommand(pool, {
    id: 2,
    user_id: 'admin-user',
    group_id: 'admin@g.us',
    message_id: 'correct-1',
    body: '!corrigir 1 @Vinicius',
    display_name: 'ADM',
  });

  assert.ok(response);
  assert.match(response, /Mencione a pessoa/);
  assert.match(response, /Nenhum cadastro foi alterado/);
  assert.equal(queryCount, 1);
});

test('mensagens fora dos comandos do Somador seguem para o fluxo normal', async () => {
  const pool = {
    query: async () => {
      throw new Error('Não deveria consultar o banco para texto comum');
    },
  } as unknown as Pool;
  const response = await somadorMemberCommand(pool, {
    id: 3,
    user_id: 'test-user',
    group_id: 'test@g.us',
    message_id: 'normal-1',
    body: 'Bom dia, pessoal!',
    display_name: 'Vinícius Eduardo',
  });

  assert.equal(response, null);
});
