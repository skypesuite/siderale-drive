// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Backend } from '../services/backend';
import type { Logger } from '../services/logger';

export interface SelfTestStep {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

/**
 * End-to-end drive test used by scripts/drive-selftest.mjs with `--local-test`.
 * It exercises the real Windows path: Explorer-style filesystem calls ->
 * WinFsp -> rclone -> local WebDAV -> storage engine -> mock Telegram store,
 * and then verifies the files came back through the index.
 */
export async function runDriveSelfTest(
  backend: Backend,
  logger: Logger,
  outFile: string,
): Promise<{ ok: boolean; steps: SelfTestStep[]; error?: string }> {
  const steps: SelfTestStep[] = [];
  const push = (name: string, ok: boolean, ms: number, detail?: string) => {
    steps.push({ name, ok, ms, detail });
    logger[ok ? 'info' : 'error']('selftest', `${ok ? 'PASS' : 'FAIL'} ${name} (${ms} ms)${detail ? ` — ${detail}` : ''}`);
  };
  const timed = async (name: string, fn: () => Promise<string | void>) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      push(name, true, Date.now() - t0, detail ?? undefined);
    } catch (error) {
      push(name, false, Date.now() - t0, (error as Error).message);
      throw error;
    }
  };

  let mounted = false;
  let drivePath = '';
  try {
    const status = await backend.mount();
    mounted = status.mounted;
    if (!status.letter) throw new Error(status.errorCode ?? 'mount returned no drive letter');
    const letter = status.letter.replace(/:$/, '');
    drivePath = `${letter}:\\`;
    push('mount', true, 0, `drive ${drivePath}`);

    const root = path.join(drivePath, 'SelfTest');
    await timed('mkdir', async () => {
      await fsp.mkdir(root, { recursive: true });
    });

    const hello = path.join(root, 'ciao.txt');
    const helloBody = `Siderale Drive self-test ${new Date().toISOString()}\r\nlinea due\r\n`;
    await timed('write small file', async () => {
      await fsp.writeFile(hello, helloBody, 'utf8');
    });
    await timed('read back small file', async () => {
      const read = await fsp.readFile(hello, 'utf8');
      if (read !== helloBody) throw new Error('content mismatch');
    });
    const renamed = path.join(root, 'ciao-rinominato.txt');
    await timed('rename', async () => {
      await fsp.rename(hello, renamed);
      const exists = await fsp
        .access(hello)
        .then(() => true)
        .catch(() => false);
      if (exists) throw new Error('old name still exists');
      const read = await fsp.readFile(renamed, 'utf8');
      if (read !== helloBody) throw new Error('content mismatch after rename');
    });
    await timed('directory listing', async () => {
      const names = await fsp.readdir(root);
      if (!names.includes('ciao-rinominato.txt')) throw new Error(`missing file in listing: ${names.join(',')}`);
    });

    const big = path.join(root, 'grande.bin');
    const bigData = crypto.randomBytes(20 * 1024 * 1024);
    const bigHash = crypto.createHash('sha256').update(bigData).digest('hex');
    await timed('write 20 MiB file (multi-chunk)', async () => {
      await fsp.writeFile(big, bigData);
    });
    await timed('read back 20 MiB file', async () => {
      const read = await fsp.readFile(big);
      if (read.length !== bigData.length) throw new Error(`size ${read.length} != ${bigData.length}`);
      const hash = crypto.createHash('sha256').update(read).digest('hex');
      if (hash !== bigHash) throw new Error('sha256 mismatch');
    });

    await timed('wait for rclone write-back and background uploads', async () => {
      const deadline = Date.now() + 180_000;
      let lastNames = '';
      while (Date.now() < deadline) {
        const entries = await backend.list('/SelfTest');
        lastNames = entries.map((e) => e.name).join(', ');
        const big = entries.find((e) => e.name === 'grande.bin');
        const small = entries.find((e) => e.name === 'ciao-rinominato.txt');
        const busy = backend.transfers().some((t) => t.status === 'queued' || t.status === 'running' || t.status === 'paused');
        if (big && small && big.status === 'ready' && !busy) return `indexed: ${lastNames}`;
        await new Promise((r) => setTimeout(r, 500));
      }
      throw new Error(`uploads did not reach the index within 180s (last: ${lastNames || 'empty'})`);
    });

    await timed('index reflects uploaded files and chunk refs', async () => {
      const entries = await backend.list('/SelfTest');
      const names = entries.map((e) => e.name).sort();
      if (!names.includes('ciao-rinominato.txt') || !names.includes('grande.bin')) {
        throw new Error(`unexpected index entries: ${names.join(',')}`);
      }
      const uploaded = entries.find((e) => e.name === 'grande.bin');
      if (!uploaded || uploaded.status !== 'ready') throw new Error(`grande.bin status ${uploaded?.status}`);
      if (uploaded.chunks < 2) throw new Error(`expected at least 2 chunks, got ${uploaded.chunks}`);
      return `files: ${names.join(', ')}; chunk: ${uploaded.chunks}`;
    });

    await timed('delete files and folder', async () => {
      await fsp.unlink(renamed);
      await fsp.unlink(big);
      await fsp.rmdir(root);
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const entries = await backend.list('/SelfTest').catch(() => []);
        if (entries.length === 0) {
          const exists = await fsp
            .access(root)
            .then(() => true)
            .catch(() => false);
          if (!exists) return;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      throw new Error('folder still present after delete');
    });

    await timed('unmount', async () => {
      const status = await backend.unmount();
      if (status.mounted) throw new Error('still mounted');
      await new Promise((r) => setTimeout(r, 1500));
      const gone = await fsp
        .stat(drivePath)
        .then(() => false)
        .catch(() => true);
      if (!gone) throw new Error('drive letter still reachable');
    });
    mounted = false;

    const result = { ok: steps.every((s) => s.ok), steps, finishedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8');
    return result;
  } catch (error) {
    if (mounted) {
      try {
        await backend.unmount();
      } catch {
        /* ignore */
      }
    }
    const result = { ok: false, steps, error: (error as Error).message, finishedAt: new Date().toISOString() };
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8');
    logger.error('selftest', 'Drive self-test failed', error);
    return result;
  }
}
