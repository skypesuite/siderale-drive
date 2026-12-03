// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Backend } from '../services/backend';
import type { Logger } from '../services/logger';
import type { AuthState, DriveStatus } from '../../shared/types';

/**
 * Real-Telegram acceptance harness for the TEST data centres.
 *
 * It exercises the same backend used by the UI (auth, storage engine, WebDAV +
 * rclone mount, transfers, session vault) against Telegram's official test
 * servers, with a dedicated test account and a dedicated data directory.
 * The user's DPAPI credentials are read in place (credentialsDir) and never
 * copied, printed or written anywhere.
 */

export interface DcHarnessStep {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

export interface DcHarnessOptions {
  createBackend: () => Promise<Backend>;
  logger: Logger;
  outFile: string;
  phone: string;
  code: string;
  /** Optional test-account 2FA password (the official test account may use one). */
  password?: string;
  dropConnection?: (backend: Backend) => Promise<void>;
}

const TEST_FILE_BYTES = 62 * 1024 * 1024; // > 3 chunks of 16 MiB

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(label: string, timeoutMs: number, probe: () => Promise<T | null>, intervalMs = 500): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value !== null) return value;
    } catch (error) {
      const message = (error as Error).message;
      // Stable error codes are fatal for the current step: fail fast.
      if (/^E_[A-Z_]+/.test(message)) throw error;
      lastError = message;
    }
    await sleep(intervalMs);
  }
  throw new Error(`${label} timed out${lastError ? ` (${lastError})` : ''}`);
}

function freeDriveLetter(): string {
  for (const letter of ['T', 'U', 'V', 'W', 'S']) {
    try {
      if (!fs.existsSync(`${letter}:\\`)) return letter;
    } catch {
      return letter;
    }
  }
  throw new Error('no free drive letter');
}

function directoryOnDrive(letter: string, name: string): string {
  return `${letter.replace(/:$/, '')}:\\${name}`;
}

export async function runTelegramDcHarness(opts: DcHarnessOptions): Promise<{ ok: boolean; steps: DcHarnessStep[]; error?: string }> {
  const steps: DcHarnessStep[] = [];
  const push = (name: string, ok: boolean, ms: number, detail?: string) => {
    steps.push({ name, ok, ms, detail });
    opts.logger[ok ? 'info' : 'error']('dc-harness', `${ok ? 'PASS' : 'FAIL'} ${name} (${ms} ms)${detail ? ` — ${detail}` : ''}`);
  };
  const timed = async (name: string, fn: () => Promise<string | void>) => {
    const started = Date.now();
    try {
      const detail = await fn();
      push(name, true, Date.now() - started, detail ?? undefined);
    } catch (error) {
      push(name, false, Date.now() - started, (error as Error).message);
      throw error;
    }
  };

  let backend: Backend | null = null;
  let letter: string | null = null;
  let mounted = false;
  let folderName = '';
  let passwordSubmitted = false;
  const maybeSubmitPassword = async (state: AuthState): Promise<boolean> => {
    if (state.phase !== 'password') return false;
    if (!opts.password || passwordSubmitted) throw new Error('E_PASSWORD_NEEDED');
    passwordSubmitted = true;
    await backend!.password(opts.password);
    return true;
  };

  let lastAuthLog = '';
  const authState = async (): Promise<AuthState> => {
    if (!backend) throw new Error('backend not ready');
    const state = backend.authState();
    const line = `${state.phase}|${state.errorCode ?? ''}|${state.errorDetail ?? ''}`;
    if (line !== lastAuthLog) {
      lastAuthLog = line;
      opts.logger.debug('dc-harness', `auth phase=${state.phase} code=${state.errorCode ?? '-'} detail=${(state.errorDetail ?? '').slice(0, 160)}`);
    }
    return state;
  };

  const ensureDriveMounted = async (): Promise<DriveStatus> => {
    const status = await backend!.driveStatus();
    if (status.mounted && status.letter) return status;
    const target = letter ?? freeDriveLetter();
    letter = target;
    return backend!.mount(target);
  };

  try {
    backend = await opts.createBackend();
    push('backend created', true, 0);

    const initial = await authState();
    if (initial.phase === 'online') {
      push('existing test session restored', true, 0, `account ${initial.account?.id ?? '?'}`);
    } else {
      await timed('phone login: request code', async () => {
        await backend!.phone(opts.phone);
        const state = await waitFor('code phase', 90_000, async () => {
          const s = await authState();
          if (s.phase === 'code') return s;
          if (s.phase === 'error' || (s.phase === 'phone' && s.errorCode)) {
            throw new Error(`${s.errorCode ?? 'E_AUTH_FLOW'}: ${s.errorDetail ?? ''}`);
          }
          return null;
        });
        return `code requested for ${state.phoneMasked ?? 'test number'}`;
      });
      await timed('phone login: submit code', async () => {
        await backend!.code(opts.code);
        const state = await waitFor('online phase', 120_000, async () => {
          const s = await authState();
          if (s.phase === 'online') return s;
          if (await maybeSubmitPassword(s)) return null;
          if (s.phase === 'error' || (s.phase === 'code' && s.errorCode)) {
            throw new Error(`${s.errorCode ?? 'E_AUTH_FLOW'}: ${s.errorDetail ?? ''}`);
          }
          return null;
        });
        return `account ${state.account?.id ?? '?'} (premium=${state.account?.premium ? 'yes' : 'no'})`;
      });
    }

    const online = await waitFor('online auth', 30_000, async () => {
      const s = await authState();
      return s.phase === 'online' ? s : null;
    });
    if (!online.account) throw new Error('online state without account');

    await timed('drive channel / mount', async () => {
      const status = await ensureDriveMounted();
      mounted = status.mounted;
      if (!status.mounted || !status.letter) throw new Error(status.errorCode ?? 'mount failed');
      letter = status.letter.replace(/:$/, '');
      return `mounted ${letter}:`;
    });

    const drive = `${letter}:\\`;
    folderName = `DC-Test-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const folder = path.join(drive, folderName);
    const smallPath = path.join(folder, 'small.bin');
    const bigPath = path.join(folder, 'big.bin');
    const smallData = crypto.randomBytes(1024 * 1024);
    const bigData = crypto.randomBytes(TEST_FILE_BYTES);
    const smallHash = crypto.createHash('sha256').update(smallData).digest('hex');
    const bigHash = crypto.createHash('sha256').update(bigData).digest('hex');

    await timed('create folder on drive', async () => {
      await fsp.mkdir(folder, { recursive: true });
    });
    await timed('write 1 MiB file', async () => {
      await fsp.writeFile(smallPath, smallData);
    });
    await timed('write 62 MiB file (multi-chunk)', async () => {
      await fsp.writeFile(bigPath, bigData);
    });
    await timed('read back files with identical SHA-256', async () => {
      const small = await fsp.readFile(smallPath);
      const big = await fsp.readFile(bigPath);
      if (crypto.createHash('sha256').update(small).digest('hex') !== smallHash) throw new Error('small sha256 mismatch');
      if (crypto.createHash('sha256').update(big).digest('hex') !== bigHash) throw new Error('big sha256 mismatch');
      return 'both hashes match';
    });
    await timed('partial read (Range) at 30 MiB', async () => {
      const handle = await fsp.open(bigPath, 'r');
      try {
        const buffer = Buffer.alloc(1024 * 1024);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 30 * 1024 * 1024);
        if (bytesRead !== buffer.length) throw new Error(`short read: ${bytesRead}`);
        if (!buffer.equals(bigData.subarray(30 * 1024 * 1024, 31 * 1024 * 1024))) throw new Error('range content mismatch');
        return '1 MiB range at 30 MiB matches';
      } finally {
        await handle.close();
      }
    });

    await timed('wait for Telegram uploads and index', async () => {
      const deadline = Date.now() + 300_000;
      let last = '';
      while (Date.now() < deadline) {
        const entries = await backend!.list(`/${folderName}`);
        last = entries.map((e) => `${e.name}:${e.status}:${e.chunks}`).join(', ');
        const small = entries.find((e) => e.name === 'small.bin');
        const big = entries.find((e) => e.name === 'big.bin');
        const busy = backend!.transfers().some((t) => t.status === 'running' || t.status === 'queued' || t.status === 'paused');
        if (small?.status === 'ready' && big?.status === 'ready' && !busy) {
          if (big.sha256 && big.sha256 !== bigHash) throw new Error('index sha256 mismatch');
          if (big.chunks < 4) throw new Error(`expected >=4 chunks, got ${big.chunks}`);
          return `small ready, big ready sha256 ok, chunks=${big.chunks}`;
        }
        await sleep(1000);
      }
      throw new Error(`uploads did not finish (${last})`);
    });

    await timed('rename and move', async () => {
      const renamed = path.join(folder, 'small-renamed.bin');
      await fsp.rename(smallPath, renamed);
      const sub = path.join(folder, 'sub');
      await fsp.mkdir(sub, { recursive: true });
      const moved = path.join(sub, 'big-moved.bin');
      await fsp.rename(bigPath, moved);
      const read = await fsp.readFile(moved);
      if (crypto.createHash('sha256').update(read).digest('hex') !== bigHash) throw new Error('hash after move mismatch');
      return 'renamed small, moved big into sub/, hash still valid';
    });

    if (opts.dropConnection) {
      await timed('network drop and reconnect', async () => {
        await opts.dropConnection!(backend!);
        await sleep(2000);
        await waitFor('reconnected online', 120_000, async () => {
          const s = await authState();
          return s.phase === 'online' ? s : null;
        }, 1000);
        const status = await backend!.driveStatus();
        return status.mounted ? 'reconnected while mounted' : 'reconnected (drive not mounted)';
      });
      await timed('read after reconnect', async () => {
        const read = await fsp.readFile(path.join(folder, 'sub', 'big-moved.bin'));
        if (crypto.createHash('sha256').update(read).digest('hex') !== bigHash) throw new Error('hash after reconnect mismatch');
        return 'data intact after reconnect';
      });
    }

    await timed('delete files and folder', async () => {
      await fsp.rm(path.join(folder, 'sub'), { recursive: true, force: true });
      await fsp.rm(path.join(folder, 'small-renamed.bin'), { force: true });
      await fsp.rmdir(folder);
      return 'deleted via drive';
    });

    await timed('unmount', async () => {
      const status = await backend!.unmount();
      mounted = status.mounted;
      if (status.mounted) throw new Error('still mounted');
      await sleep(1500);
      if (fs.existsSync(drive)) throw new Error('drive letter still reachable');
      return 'drive removed';
    });

    await timed('restart app and restore session + auto-mount', async () => {
      await backend!.dispose();
      backend = null;
      backend = await opts.createBackend();
      const state = await waitFor('restored online', 120_000, async () => {
        const s = await authState();
        return s.phase === 'online' ? s : null;
      }, 1000);
      const mountedStatus = await waitFor('auto-mount after restart', 120_000, async () => {
        const status = await backend!.driveStatus();
        return status.mounted ? status : null;
      }, 1000);
      mounted = mountedStatus.mounted;
      letter = (mountedStatus.letter ?? '').replace(/:$/, '');
      if (!letter) throw new Error('no drive letter after restart');
      return `session restored for ${state.account?.id ?? '?'}, auto-mounted ${letter}:`;
    });

    await timed('read a file after restart', async () => {
      const marker = path.join(`${letter}:\\`, 'restart-check.bin');
      const payload = crypto.randomBytes(256 * 1024);
      await fsp.writeFile(marker, payload);
      const read = await fsp.readFile(marker);
      if (!read.equals(payload)) throw new Error('restart read mismatch');
      await fsp.unlink(marker);
      return 'write/read after restart OK';
    });

    await timed('logout invalidates the session', async () => {
      await backend!.unmount();
      mounted = false;
      await backend!.logout();
      await waitFor('logged out', 60_000, async () => {
        const s = await authState();
        return s.phase === 'logged_out' ? s : null;
      });
      return 'logged out';
    });

    await timed('new phone login after logout', async () => {
      await backend!.phone(opts.phone);
      await waitFor('code phase', 90_000, async () => {
        const s = await authState();
        return s.phase === 'code' ? s : null;
      });
      await backend!.code(opts.code);
      await waitFor('online phase', 120_000, async () => {
        const s = await authState();
        if (s.phase === 'online') return s;
        if (await maybeSubmitPassword(s)) return null;
        if (s.phase === 'error') throw new Error(s.errorCode ?? 'E_AUTH_FLOW');
        return null;
      });
      return 'logged in again';
    });

    if (mounted) {
      try {
        await backend.unmount();
      } catch {
        /* ignore */
      }
    }
    try {
      await backend.dispose();
    } catch {
      /* ignore */
    }
    const result = { ok: steps.every((s) => s.ok), steps, finishedAt: new Date().toISOString() };
    writeResult(opts.outFile, result);
    return result;
  } catch (error) {
    if (backend) {
      try {
        if (mounted) await backend.unmount();
      } catch {
        /* ignore */
      }
      try {
        await backend.dispose();
      } catch {
        /* ignore */
      }
    }
    const result = { ok: false, steps, error: (error as Error).message, finishedAt: new Date().toISOString() };
    writeResult(opts.outFile, result);
    opts.logger.error('dc-harness', 'Real Telegram test-DC harness failed', error);
    return result;
  }
}

function writeResult(file: string, result: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result, null, 2), 'utf8');
}
