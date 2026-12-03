// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IndexStore, TOMBSTONE_TTL_MS } from '../../src/main/engine/index-store';
import { MockRemoteStore } from '../../src/main/engine/mock-remote';
import { TransferManager } from '../../src/main/engine/transfers';
import {
  failingRemote,
  indexFileText,
  makeEnv,
  remoteMessageFiles,
  savedNode,
  silentLogger,
  sleep,
  slowUploadRemote,
  stagingFiles,
  transfersFile,
  waitFor,
  waitReady,
  writeFile,
} from './helpers/deletion-env';

const TOMBSTONE_KEYS = ['deleted', 'id', 'mtime', 'parentId', 'version'];

// ---------------------------------------------------------------------------
// Provider / permanent deletion
// ---------------------------------------------------------------------------

test('provider.remove: anonymous tombstone, full Telegram/cache/staging/history cleanup', async () => {
  const env = makeEnv({ chunkSize: 8192 });
  env.transfers.start();
  await env.provider.mkdir('/CartellaSegreta');
  const data = crypto.randomBytes(20_000);
  const nodeId = await writeFile(env, '/CartellaSegreta/SegretoUno.txt', data);
  await waitReady(env, nodeId);
  const nodeBefore = env.index.get(nodeId)!;
  assert.equal(nodeBefore.chunks.length, 3);
  assert.ok(remoteMessageFiles(env).length >= 3);

  // Simulate cached chunks (the cache is keyed by message id).
  for (const chunk of nodeBefore.chunks) env.cache.put(`${chunk.messageId}:${chunk.index}`, Buffer.from('cached'));
  assert.equal(env.cache.stats().entries, 3);
  assert.ok(env.transfers.records().length >= 1, 'completed upload must be in the history');

  await env.provider.remove('/CartellaSegreta/SegretoUno.txt');

  const tombstone = env.index.get(nodeId)!;
  assert.equal(tombstone.deleted, true);
  assert.equal(tombstone.name, '');
  assert.equal(tombstone.size, 0);
  assert.equal(tombstone.sha256, null);
  assert.deepEqual(tombstone.chunks, []);
  assert.equal(tombstone.channelId, null);
  assert.equal(tombstone.stagingPath, null);

  await waitFor(() => env.transfers.deletionState().pending === 0, 10_000, 'deletion queue drain');
  assert.equal(remoteMessageFiles(env).length, 0, 'every Telegram chunk must be deleted');
  assert.equal(env.cache.stats().entries, 0, 'chunk cache must be purged');
  assert.deepEqual(stagingFiles(env), []);
  assert.equal(env.transfers.records().length, 0, 'transfer history must be removed');

  // On disk and in the remote index the tombstone only carries sync-safe fields.
  const saved = savedNode(env, nodeId)!;
  assert.deepEqual(Object.keys(saved).sort(), [...TOMBSTONE_KEYS].sort());
  const raw = indexFileText(env);
  assert.ok(!raw.includes('SegretoUno'), 'file name leaked in index.json');
  assert.ok(!raw.includes('messageId'), 'chunk references leaked in index.json');
  assert.ok(env.index.resolve('/CartellaSegreta'), 'the parent folder stays alive (only the file was removed)');
  if (nodeBefore.sha256) assert.ok(!raw.includes(nodeBefore.sha256), 'full hash leaked in index.json');
  const remotePayload = JSON.stringify(env.index.toRemote());
  assert.ok(!remotePayload.includes('SegretoUno'));
  assert.ok(!remotePayload.includes('messageId'), 'the remote index must not carry chunk references for tombstones');
  env.close();
});

test('provider.removeTree recursively deletes folders and multi-selection removes many files', async () => {
  const env = makeEnv();
  env.transfers.start();
  await env.provider.mkdir('/Albero');
  await env.provider.mkdir('/Albero/Sotto');
  const ids = [
    await writeFile(env, '/Albero/uno.bin', Buffer.alloc(1000, 1)),
    await writeFile(env, '/Albero/Sotto/due.bin', Buffer.alloc(2000, 2)),
    await writeFile(env, '/Albero/tre.bin', Buffer.alloc(3000, 3)),
    await writeFile(env, '/radice1.bin', Buffer.alloc(10, 4)),
    await writeFile(env, '/radice2.bin', Buffer.alloc(10, 5)),
  ];
  for (const id of ids) await waitReady(env, id);

  await env.provider.removeTree('/Albero');
  assert.equal(env.index.resolve('/Albero'), null);
  for (const id of ids.slice(0, 3)) assert.equal(env.index.get(id)?.deleted, true);

  const removed = env.provider.removePaths(['/radice1.bin', '/radice2.bin', '/non-esiste.bin']);
  assert.equal(removed, 2);
  assert.equal(env.index.resolve('/radice1.bin'), null);
  assert.equal(env.index.resolve('/radice2.bin'), null);

  await waitFor(() => env.transfers.deletionState().pending === 0, 10_000, 'deletion queue drain');
  assert.equal(remoteMessageFiles(env).length, 0);
  assert.equal(env.transfers.records().length, 0);
  for (const id of ids) {
    const saved = savedNode(env, id)!;
    assert.deepEqual(Object.keys(saved).sort(), [...TOMBSTONE_KEYS].sort());
  }
  env.close();
});

test('Explorer DELETE (provider.remove/removeTree) and the UI removal use the same complete path', async () => {
  interface Outcome {
    tombstones: Array<string[]>;
    remoteFiles: number;
    cacheEntries: number;
    staging: number;
    records: number;
  }
  const run = async (mode: 'explorer' | 'ui', kind: 'file' | 'folder'): Promise<Outcome> => {
    const env = makeEnv();
    env.transfers.start();
    if (kind === 'file') {
      const id = await writeFile(env, '/stesso.bin', crypto.randomBytes(5000));
      await waitReady(env, id);
      const node = env.index.get(id)!;
      for (const chunk of node.chunks) env.cache.put(`${chunk.messageId}:${chunk.index}`, Buffer.from('cached'));
      if (mode === 'explorer') await env.provider.remove('/stesso.bin');
      else await env.provider.removePaths(['/stesso.bin']);
    } else {
      await env.provider.mkdir('/Cartella');
      const id = await writeFile(env, '/Cartella/dentro.bin', crypto.randomBytes(5000));
      await waitReady(env, id);
      const node = env.index.get(id)!;
      for (const chunk of node.chunks) env.cache.put(`${chunk.messageId}:${chunk.index}`, Buffer.from('cached'));
      if (mode === 'explorer') await env.provider.removeTree('/Cartella');
      else await env.provider.removePaths(['/Cartella']);
    }
    await waitFor(() => env.transfers.deletionState().pending === 0, 10_000, 'drain');
    const outcome: Outcome = {
      tombstones: env.index
        .allNodes()
        .filter((node) => node.deleted)
        .map((node) => Object.keys(savedNode(env, node.id) ?? {}).sort()),
      remoteFiles: remoteMessageFiles(env).length,
      cacheEntries: env.cache.stats().entries,
      staging: stagingFiles(env).length,
      records: env.transfers.records().length,
    };
    env.close();
    return outcome;
  };

  for (const kind of ['file', 'folder'] as const) {
    const explorer = await run('explorer', kind);
    const ui = await run('ui', kind);
    assert.deepEqual(ui, explorer, `DELETE via Explorer and UI must produce the same outcome for a ${kind}`);
    assert.equal(explorer.remoteFiles, 0);
    assert.equal(explorer.cacheEntries, 0);
    assert.equal(explorer.staging, 0);
    assert.equal(explorer.records, 0);
    for (const keys of explorer.tombstones) assert.deepEqual(keys, [...TOMBSTONE_KEYS].sort());
  }
});

// ---------------------------------------------------------------------------
// TransferManager deletion (completed / running / queued)
// ---------------------------------------------------------------------------

test('deleting a completed upload removes its transfer record', async () => {
  const env = makeEnv();
  env.transfers.start();
  const nodeId = await writeFile(env, '/completato.bin', crypto.randomBytes(4000));
  await waitReady(env, nodeId);
  assert.equal(env.transfers.records().length, 1);
  env.provider.removePaths(['/completato.bin']);
  assert.equal(env.transfers.records().length, 0, 'history must disappear immediately');
  await waitFor(() => env.transfers.deletionState().pending === 0, 10_000, 'drain');
  assert.equal(remoteMessageFiles(env).length, 0);
  env.close();
});

test('deleting an in-flight upload cancels the job and deletes even the late chunk', async () => {
  const env = makeEnv({ chunkSize: 8192, remoteFactory: (inner) => slowUploadRemote(inner, 120), settings: { speedLimitKBps: 0 } });
  env.transfers.start();
  const nodeId = (await writeFile(env, '/inCorso.bin', crypto.randomBytes(8192 * 4))) as string;
  await waitFor(() => (env.index.get(nodeId)?.chunks.length ?? 0) >= 1, 10_000, 'first chunk uploaded');
  assert.equal(env.transfers.records().length, 1);
  env.provider.removePaths(['/inCorso.bin']);
  assert.equal(env.transfers.records().length, 0, 'running job record must be removed');
  await waitFor(
    () => env.transfers.deletionState().pending === 0 && remoteMessageFiles(env).length === 0,
    15_000,
    'in-flight chunk cleanup',
  );
  await sleep(400);
  assert.equal(env.transfers.deletionState().pending, 0);
  assert.equal(remoteMessageFiles(env).length, 0, 'a chunk uploaded after the snapshot must still be deleted');
  assert.equal(env.index.get(nodeId)?.deleted, true);
  assert.deepEqual(stagingFiles(env), []);
  env.close();
});

test('deleting a queued upload drops its record and staging file', async () => {
  const env = makeEnv();
  // TransferManager deliberately not started: the job stays queued.
  const nodeId = await writeFile(env, '/inCoda.bin', crypto.randomBytes(3000));
  const records = env.transfers.records();
  assert.equal(records.length, 1);
  assert.ok(['queued', 'running'].includes(records[0]!.status));
  assert.equal(stagingFiles(env).length, 1);
  env.provider.removePaths(['/inCoda.bin']);
  assert.equal(env.transfers.records().length, 0);
  assert.equal(env.index.get(nodeId)?.deleted, true);
  assert.deepEqual(stagingFiles(env), []);
  env.close();
});

test('transfers.deleteTransfer for a completed upload removes record, node and Telegram data', async () => {
  const env = makeEnv();
  env.transfers.start();
  const nodeId = await writeFile(env, '/daEliminare.bin', crypto.randomBytes(6000));
  await waitReady(env, nodeId);
  const node = env.index.get(nodeId)!;
  for (const chunk of node.chunks) env.cache.put(`${chunk.messageId}:${chunk.index}`, Buffer.from('cached'));
  const record = env.transfers.records()[0]!;
  await env.transfers.deleteTransfer(record.id);
  assert.equal(env.transfers.records().length, 0);
  assert.equal(env.index.get(nodeId)?.deleted, true);
  await waitFor(() => env.transfers.deletionState().pending === 0, 10_000, 'drain');
  assert.equal(remoteMessageFiles(env).length, 0);
  assert.equal(env.cache.stats().entries, 0);
  assert.deepEqual(stagingFiles(env), []);
  env.close();
});

test('transfers.deleteTransfer for an in-progress upload cancels it and cleans up', async () => {
  const env = makeEnv({ chunkSize: 8192, remoteFactory: (inner) => slowUploadRemote(inner, 120) });
  env.transfers.start();
  const nodeId = await writeFile(env, '/attivo.bin', crypto.randomBytes(8192 * 4));
  await waitFor(() => (env.index.get(nodeId)?.chunks.length ?? 0) >= 1, 10_000, 'first chunk uploaded');
  const record = env.transfers.records()[0]!;
  await env.transfers.deleteTransfer(record.id);
  assert.equal(env.transfers.records().length, 0);
  await waitFor(
    () => env.transfers.deletionState().pending === 0 && remoteMessageFiles(env).length === 0,
    15_000,
    'cleanup',
  );
  await sleep(400);
  assert.equal(env.transfers.deletionState().pending, 0);
  assert.equal(remoteMessageFiles(env).length, 0);
  assert.equal(env.index.get(nodeId)?.deleted, true);
  assert.deepEqual(stagingFiles(env), []);
  env.close();
});

// ---------------------------------------------------------------------------
// Persistent deletion queue: unlimited retries and restart recovery
// ---------------------------------------------------------------------------

test('deletion queue never gives up, persists across a restart and drains afterwards', async () => {
  let attempts = 0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-queue-'));
  const env = makeEnv({
    dir,
    retryBaseMs: 10,
    retryMaxMs: 40,
    remoteFactory: (inner) =>
      failingRemote(
        inner,
        () => attempts < 9,
        () => {
          attempts += 1;
        },
      ),
  });
  env.transfers.start();
  const nodeId = await writeFile(env, '/coda.bin', crypto.randomBytes(3000));
  await waitReady(env, nodeId);
  env.provider.removePaths(['/coda.bin']);

  // Far more than the old 6-attempt cap: the job must still be there.
  await waitFor(() => attempts >= 8, 15_000, 'eight failed delete attempts');
  const pendingState = env.transfers.deletionState();
  assert.ok(pendingState.pending > 0, 'deletion must still be pending after 8 failures');
  assert.equal(pendingState.lastError, 'E_FLOOD_WAIT');
  assert.match(pendingState.lastError!, /^E_[A-Z_]+$/);
  assert.ok(!pendingState.lastError!.includes('coda'));
  const persisted = transfersFile(env);
  assert.equal(persisted.deletions.length, 1, 'deletion job must be persisted in transfers.json');
  assert.ok(persisted.deletions[0]!.messageIds.length >= 1);

  // Restart: a brand new TransferManager on the same dataDir must resume it.
  env.transfers.stop();
  await sleep(100);
  const manager2 = new TransferManager({
    index: env.index,
    remote: new MockRemoteStore(dir),
    dataDir: dir,
    cache: env.cache,
    deletionRetryBaseMs: 10,
    deletionRetryMaxMs: 40,
    logger: silentLogger,
    settings: () => env.settings,
    encryptionKey: () => null,
    onProgress: () => undefined,
    onToast: () => undefined,
    onStructureChanged: () => undefined,
  });
  manager2.start();
  await waitFor(() => manager2.deletionState().pending === 0, 15_000, 'restarted queue drain');
  assert.equal(manager2.deletionState().lastError, null);
  assert.equal(remoteMessageFiles(env).length, 0);
  assert.equal(transfersFile(env).deletions.length, 0);
  manager2.stop();
  env.close();
});

// ---------------------------------------------------------------------------
// Tombstones: migration, TTL, remote payload
// ---------------------------------------------------------------------------

test('legacy tombstones are anonymized when the index is loaded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-migrate-'));
  fs.mkdirSync(path.join(dir, 'index'), { recursive: true });
  const legacy = {
    id: 'legacy-tombstone',
    parentId: null,
    name: 'vecchio-segreto.txt',
    type: 'file',
    size: 12345,
    mtime: Date.now() - 1000,
    ctime: Date.now() - 2000,
    sha256: 'ab'.repeat(32),
    encrypted: true,
    status: 'ready',
    chunks: [{ index: 0, messageId: 777, size: 12345, sha256: 'ab'.repeat(32), encrypted: true }],
    channelId: '-100123456789',
    version: 42,
    deleted: true,
    stagingPath: 'C:\\Users\\balla\\segreto.part',
    errorCode: 'E_OLD',
  };
  const meta = {
    schema: 2,
    deviceId: 'legacy-device',
    lamport: 50,
    generation: 3,
    driveChannelId: null,
    driveChannelAccessHash: null,
    updatedAt: Date.now(),
  };
  fs.writeFileSync(
    path.join(dir, 'index', 'index.json'),
    JSON.stringify({ schema: 2, meta, nodes: [legacy] }),
    'utf8',
  );
  const index = new IndexStore(dir);
  const node = index.get('legacy-tombstone')!;
  assert.equal(node.deleted, true);
  assert.equal(node.name, '');
  assert.equal(node.size, 0);
  assert.equal(node.sha256, null);
  assert.deepEqual(node.chunks, []);
  assert.equal(node.channelId, null);
  assert.equal(node.stagingPath, null);
  // The migration persisted immediately, and only the anonymous fields remain.
  const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'index', 'index.json'), 'utf8')) as {
    nodes: Array<Record<string, unknown>>;
  };
  const saved = persisted.nodes.find((entry) => entry.id === 'legacy-tombstone')!;
  assert.deepEqual(Object.keys(saved).sort(), [...TOMBSTONE_KEYS].sort());
  const raw = fs.readFileSync(path.join(dir, 'index', 'index.json'), 'utf8');
  for (const forbidden of [
    'vecchio-segreto',
    'C:\\\\Users',
    'segreto.part',
    '"sha256"',
    '"chunks"',
    '"channelId"',
    '"stagingPath"',
    '"name"',
    '"size"',
  ]) {
    assert.ok(!raw.includes(forbidden), `legacy data "${forbidden}" must not be persisted`);
  }
  assert.ok(!JSON.stringify(index.toRemote()).includes('vecchio-segreto'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('tombstones expire after 7 days and keep sync metadata until then', () => {
  assert.equal(TOMBSTONE_TTL_MS, 7 * 24 * 3600 * 1000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdr-ttl-'));
  const index = new IndexStore(dir);
  const oldFile = index.upsertFile('root', 'vecchio.bin', 10, '/tmp/a.part', false);
  const freshFile = index.upsertFile('root', 'nuovo.bin', 10, '/tmp/b.part', false);
  index.remove(oldFile.id);
  index.remove(freshFile.id);
  index.get(oldFile.id)!.mtime = Date.now() - TOMBSTONE_TTL_MS - 60_000;
  assert.equal(index.purgeTombstones(), 1, 'only the tombstone older than 7 days is swept');
  assert.equal(index.get(oldFile.id), null);
  assert.equal(index.get(freshFile.id)?.deleted, true);
  index.save();
  const reloaded = new IndexStore(dir);
  assert.equal(reloaded.get(oldFile.id), null);
  assert.equal(reloaded.get(freshFile.id)?.deleted, true);
  // Saving also applies the TTL: a stale tombstone disappears on the next write.
  const second = new IndexStore(dir);
  const stale = second.upsertFile('root', 'stantio.bin', 1, '/tmp/c.part', false);
  second.remove(stale.id);
  second.get(stale.id)!.mtime = Date.now() - TOMBSTONE_TTL_MS - 1;
  second.save();
  assert.equal(second.get(stale.id), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
