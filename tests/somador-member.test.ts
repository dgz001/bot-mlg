import test from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import {
  normalizeSomadorMemberName,
  somadorMemberCommand,
} from '../src/infra/somador-member.ts';

test('normaliza os 26 nomes oficiais da lista de clubes', () => {
  const roster = [
    ['Vinícius Eduardo', 'vinicius eduardo'],
    ['~Amério', 'amerio'],
    ['Ricardo Barbosa😎', 'ricardo barbosa'],
    ['~Natan', 'natan'],
    ['Fernando Galdino', 'fernando galdino'],
    ['~Gs', 'gs'],
    ['~maikon', 'maikon'],
    ['Ronald Rafael', 'ronald rafael'],
    ['~S.Santos', 's santos'],
    ['~Vinicius', 'vinicius'],
    ['Eduardo⚡', 'eduardo'],
    ['~M.', 'm'],
    ['~José', 'jose'],
    ['Anderson Efootball', 'anderson efootball'],
    ['Guilherme Oliveira', 'guilherme oliveira'],
    ['~A.L.S', 'a l s'],
    ['~Rafa Santos 👻', 'rafa santos'],
    ['~Vinicius Da Silva', 'vinicius da silva'],
    ['D. 𝙻𝚞𝚔𝚊𝚜.𝚜', 'd lukas s'],
    ['Enio', 'enio'],
    ['~Guilherme Vieira', 'guilherme vieira'],
    ['~NILSINHO SOUSA 🐊 JnStore', 'nilsinho sousa jnstore'],
    ['~Arthur', 'arthur'],
    ['~Rodrigo Nascimento', 'rodrigo nascimento'],
    ['~Biel⚽️', 'biel'],
    ['Van Pereira', 'van pereira'],
  ] as const;

  assert.equal(roster.length, 26);
  for (const [displayName, expected] of roster) {
    assert.equal(normalizeSomadorMemberName(displayName), expected, displayName);
  }
});

test('a normalização ignora acentos, caixa, emojis e pontuação de apelidos', () => {
  assert.equal(
    normalizeSomadorMemberName('  ~D. 𝙻𝚞𝚔𝚊𝚜.𝚜  '),
    'd lukas s',
  );
  assert.equal(normalizeSomadorMemberName('Biel⚽️'), 'biel');
  assert.equal(normalizeSomadorMemberName(''), '');
  assert.equal(normalizeSomadorMemberName(null), '');
});

test('!ajuda responde cordialmente e lista os comandos do Somador', async () => {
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
  assert.match(response, /!saldo/);
  assert.match(response, /!limites/);
  assert.match(response, /!negociacoes/);
  assert.match(response, /!cancelar 2/);
});

test('mensagens fora dos comandos do Somador seguem para o fluxo normal', async () => {
  const pool = {
    query: async () => {
      throw new Error('Não deveria consultar o banco para texto comum');
    },
  } as unknown as Pool;
  const response = await somadorMemberCommand(pool, {
    id: 2,
    user_id: 'test-user',
    group_id: 'test@g.us',
    message_id: 'normal-1',
    body: 'Bom dia, pessoal!',
    display_name: 'Vinícius Eduardo',
  });

  assert.equal(response, null);
});
