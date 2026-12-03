// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chunkCount, readChunks, sanitizeName, sha256Buffer, sha256File, splitName, uniqueName } from '../../src/main/engine/chunker';

test('chunk count maths', () => {
  assert.equal(chunkCount(0), 0);
  assert.equal(chunkCount(1), 1);
  assert.equal(chunkCount(100, 10), 10);
  assert.equal(chunkCount(101, 10), 11);
});

test('readChunks produces exact concatenation and sizes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-chunk-'));
  const file = path.join(dir, 'data.bin');
  const data = Buffer.alloc(10 * 1024 + 123, 3);
  fs.writeFileSync(file, data);
  const chunks: Buffer[] = [];
  let lastIndex = -1;
  for await (const chunk of readChunks(file, 1024)) {
    assert.equal(chunk.index, lastIndex + 1);
    lastIndex = chunk.index;
    chunks.push(chunk.data);
  }
  assert.equal(lastIndex, 10);
  assert.deepEqual(Buffer.concat(chunks), data);
  assert.equal(await sha256File(file), sha256Buffer(data));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sanitizeName removes Windows-invalid characters and reserved names', () => {
  assert.equal(sanitizeName('a<b>c:d"e/f\\g|h?i*j'), 'a_b_c_d_e_f_g_h_i_j');
  assert.equal(sanitizeName('CON'), '_CON');
  assert.equal(sanitizeName('   '), 'senza-nome');
  assert.equal(sanitizeName('..'), 'senza-nome');
  assert.ok(sanitizeName('x'.repeat(400)).length <= 180);
});

test('uniqueName keeps the extension', () => {
  const existing = new Set(['foto.jpg', 'foto (2).jpg']);
  assert.equal(uniqueName('foto.jpg', existing), 'foto (3).jpg');
  assert.deepEqual(splitName('foto.jpg'), { base: 'foto', ext: '.jpg' });
});
