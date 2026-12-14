import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('active runtime delegates the HTTP listener to the MiniCamp worker', async () => {
  const source = await readFile(new URL('../src/worker.ts', import.meta.url), 'utf8');
  const activeBranch = source.split('} else {')[1] ?? '';

  assert.match(source, /MLG_RUNTIME_DISABLED === 'true'/);
  assert.match(activeBranch, /await import\('\.\/minicamp-worker\.ts'\)/);
  assert.doesNotMatch(activeBranch, /createServer\(|\.listen\(/);
});
