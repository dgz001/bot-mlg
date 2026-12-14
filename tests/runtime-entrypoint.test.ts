import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('active runtime delegates HTTP and WhatsApp ownership to the Resenha worker', async () => {
  const source = await readFile(new URL('../src/worker.ts', import.meta.url), 'utf8');
  assert.match(source, /await import\('\.\/resenha-worker\.ts'\)/);
  assert.doesNotMatch(source, /createServer\(|\.listen\(/);
});
