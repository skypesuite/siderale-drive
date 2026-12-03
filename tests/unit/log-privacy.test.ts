// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { failingRemote, makeEnv, transfersFile, waitFor, waitReady, writeFile } from './helpers/deletion-env';
import { Logger, LOG_PRIVACY_MARKER, redact } from '../../src/main/services/logger';

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function logFileNames(logsDir: string): string[] {
  try {
    return fs.readdirSync(logsDir).filter((name) => name.startsWith('siderale-'));
  } catch {
    return [];
  }
}

function logFileContents(logsDir: string): string {
  return logFileNames(logsDir)
    .map((name) => fs.readFileSync(path.join(logsDir, name), 'utf8'))
    .join('\n');
}

test('central redaction removes Windows/POSIX paths, file names, ids and secrets', () => {
  const unique = crypto.randomBytes(4).toString('hex');
  const line =
    `open C:\\Users\\mario\\Documenti\\Segreto-${unique}\\foto-${unique}.jpg ` +
    `and /home/mario/private/tasse-${unique}.pdf plus /Archivio/backup-${unique}.zip ` +
    `token=abcdef0123456789abcdef0123456789 node 123e4567-e89b-12d3-a456-426614174000 ` +
    `secret ${'A'.repeat(80)}`;
  const out = redact(line);
  for (const forbidden of ['mario', 'Segreto', 'foto', `tasse-${unique}`, `backup-${unique}`, 'abcdef0123456789', 'AAAA']) {
    assert.ok(!out.includes(forbidden), `"${forbidden}" leaked: ${out}`);
  }
  assert.ok(out.includes('[redacted-path]'), out);
  assert.ok(out.includes('[redacted-file]') || out.includes('[redacted-path]'), out);
  const anonymized = redact('node 123e4567-e89b-12d3-a456-426614174000', () => 'deadbeef');
  assert.ok(anonymized.includes('anon-deadbeef'), anonymized);
  assert.ok(!anonymized.includes('123e4567'), anonymized);
});

test('1.0.x log files are wiped on first 1.1.0 start and a marker is written', async () => {
  const dir = tmpDir('sdr-logs-migrate-');
  const logsDir = path.join(dir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const legacy = path.join(logsDir, 'siderale-2025-12-01.log');
  fs.writeFileSync(legacy, 'C:\\Users\\mario\\Documenti\\vecchio-segreto.txt plainFolderName\n', 'utf8');
  const migrated = new Logger(logsDir, { dataDir: dir });
  assert.equal(fs.existsSync(legacy), false, 'legacy log file must be deleted');
  assert.equal(fs.existsSync(path.join(logsDir, LOG_PRIVACY_MARKER)), true, 'migration marker must exist');
  assert.equal(migrated.list().length, 0, 'memory starts empty');
  migrated.info('test', 'hello world');
  await new Promise((resolve) => setTimeout(resolve, 100));
  migrated.close();
  const content = logFileContents(logsDir);
  assert.ok(content.includes('hello world'), content);
  assert.ok(!content.includes('vecchio-segreto'));
  assert.ok(!content.includes('mario'));
  // A second start sees the marker and must not delete the new logs.
  const before = logFileNames(logsDir);
  assert.ok(before.length >= 1);
  const second = new Logger(logsDir, { dataDir: dir });
  assert.deepEqual(logFileNames(logsDir), before);
  second.close();
  await new Promise((resolve) => setTimeout(resolve, 150));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('after upload/rename/copy/delete the logs contain no file or folder names or paths', async () => {
  const dir = tmpDir('sdr-logs-privacy-');
  const logger = new Logger(path.join(dir, 'logs'), { dataDir: dir });
  const env = makeEnv({ dir, logger });
  env.transfers.start();
  const suffix = crypto.randomBytes(4).toString('hex');
  const folder = `CartellaPrivata-${suffix}`;
  const originalName = `Segreto-${suffix}.txt`;
  const renamedName = `Rinominato-${suffix}.txt`;
  const copiedName = `Copia-${suffix}.txt`;
  await env.provider.mkdir(`/${folder}`);
  const nodeId = await writeFile(env, `/${folder}/${originalName}`, crypto.randomBytes(5000));
  await waitReady(env, nodeId);
  const handle = await env.provider.openRead(`/${folder}/${originalName}`);
  await handle.read(0, 5000);
  await handle.close();
  await env.provider.move(`/${folder}/${originalName}`, `/${folder}/${renamedName}`);
  await env.provider.copy(`/${folder}/${renamedName}`, `/${copiedName}`);
  const copiedId = env.index.resolve(`/${copiedName}`)!.id;
  await waitReady(env, copiedId);
  await env.provider.removePaths([`/${folder}/${renamedName}`, `/${copiedName}`, `/${folder}`]);
  await waitFor(() => env.transfers.deletionState().pending === 0, 15_000, 'deletion drain');

  const memory = logger.list().map((entry) => `${entry.scope} ${entry.message}`).join('\n');
  await new Promise((resolve) => setTimeout(resolve, 100));
  const disk = logFileContents(path.join(dir, 'logs'));
  const forbidden = [folder, originalName, renamedName, copiedName, suffix, dir, '/Cartella', '/Segreto', 'staging'];
  for (const token of forbidden) {
    assert.ok(!memory.includes(token), `log memory leaked "${token}": ${memory}`);
    assert.ok(!disk.includes(token), `log file leaked "${token}": ${disk}`);
  }
  // Anonymous references are stable and readable instead of the real ids.
  assert.match(memory, /anon-[0-9a-f]{8}/);
  logger.close();
  env.close();
});

test('clearAll wipes memory + log files + transfer history but keeps pending deletions and the index', async () => {
  const dir = tmpDir('sdr-logs-clear-');
  const logger = new Logger(path.join(dir, 'logs'), { dataDir: dir });
  const env = makeEnv({ dir, logger, retryBaseMs: 20, retryMaxMs: 60, remoteFactory: (inner) => failingRemote(inner, () => true) });
  env.transfers.start();
  const removeId = await writeFile(env, '/da-cancellare.bin', crypto.randomBytes(2000));
  const keepId = await writeFile(env, '/da-conservare.bin', crypto.randomBytes(2000));
  await waitReady(env, removeId);
  await waitReady(env, keepId);
  logger.info('test', 'before clear all');
  env.provider.removePaths(['/da-cancellare.bin']);
  await waitFor(() => env.transfers.deletionState().pending > 0, 10_000, 'pending deletion');
  const pendingBefore = env.transfers.deletionState().pending;
  const nodesBefore = env.index.allNodes().length;
  assert.ok(logFileNames(path.join(dir, 'logs')).length >= 1);

  // Stop the retry loop so the assertion on deleted log files is stable; the
  // pending deletion stays persisted in transfers.json.
  env.transfers.stop();
  await new Promise((resolve) => setTimeout(resolve, 100));
  await logger.clearAll();
  env.transfers.clearHistory();

  assert.equal(logger.list().length, 0, 'memory log must be empty');
  assert.deepEqual(logFileNames(path.join(dir, 'logs')), [], 'log files must be deleted');
  assert.equal(env.transfers.records().length, 0, 'transfer history must be cleared');
  assert.equal(env.transfers.deletionState().pending, pendingBefore, 'pending remote deletions must be kept');
  const persisted = transfersFile(env);
  assert.equal(persisted.deletions.length, 1, 'deletion job must still be persisted');
  assert.equal(env.index.allNodes().length, nodesBefore, 'the index must be untouched');
  assert.ok(env.index.resolve('/da-conservare.bin'), 'other files must survive');
  logger.close();
  env.close();
});
