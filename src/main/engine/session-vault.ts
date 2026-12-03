// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { SessionVault } from '../services/telegram/contract';
import {
  classifySessionFile,
  decodePlaintextSession,
  encodePlaintextSession,
} from './session-policy';

/**
 * Compile-time switch injected by the bundler (`define`). `scripts/build.mjs`
 * (production) sets it to `false`; `scripts/test.mjs` (test bundle) sets it to
 * `true`. It is a literal at bundle time, never an environment variable.
 */
declare const __SIDERALE_ALLOW_PLAINTEXT__: boolean;

/** Minimal surface of Electron `safeStorage` used by the vault (injectable in tests). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/**
 * Stores the Telegram session string encrypted with Windows DPAPI through
 * Electron `safeStorage`.
 *
 * The session is an auth key: it is NEVER written in plaintext in production.
 * When DPAPI is unavailable (some CI/automation environments) `save()` refuses
 * to persist the session and `load()` returns null, forcing a fresh login.
 *
 * The legacy `PLAIN` format exists only in the **test bundle**: `scripts/test.mjs`
 * compiles `__SIDERALE_ALLOW_PLAINTEXT__` as `true`, while the production build
 * (`scripts/build.mjs`) compiles it as `false`. With the constant false, esbuild
 * removes the plaintext save/load branches below (and the encode/decode helpers
 * they call) from `dist/main/index.cjs` through dead-code elimination, so the
 * fallback is not shipped at all — there is no runtime flag, no environment
 * variable and no code path that could re-enable it in production.
 *
 * In production any legacy `PLAIN` file found on disk is only detected, logged
 * and deleted so the user logs in again with DPAPI.
 */
export class DpapiSessionVault implements SessionVault {
  private readonly file: string;

  constructor(
    dataDir: string,
    private readonly logger?: {
      warn(scope: string, msg: string): void;
      info?(scope: string, msg: string): void;
    },
    private readonly storage: SafeStorageLike = safeStorage,
  ) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.file = path.join(dataDir, 'session.bin');
  }

  async load(): Promise<string | null> {
    try {
      if (!fs.existsSync(this.file)) return null;
      const raw = fs.readFileSync(this.file);
      const kind = classifySessionFile(raw);
      if (kind === 'plaintext') {
        if (__SIDERALE_ALLOW_PLAINTEXT__) {
          // Test bundle only: the production build compiles this branch (and the
          // decode helper it references) out.
          this.logger?.warn('security', 'Plaintext Telegram session accepted (test bundle with compile-time plaintext fallback)');
          return decodePlaintextSession(raw);
        }
        this.logger?.warn('security', 'Plaintext Telegram session found: deleting it (DPAPI is required)');
        this.deleteFile();
        return null;
      }
      if (!this.storage.isEncryptionAvailable()) {
        this.logger?.warn('security', 'DPAPI unavailable: cannot decrypt the Telegram session (login required)');
        return null;
      }
      return this.storage.decryptString(raw);
    } catch (error) {
      this.logger?.warn('security', `Unable to load Telegram session: ${String(error)}`);
      return null;
    }
  }

  async save(session: string): Promise<void> {
    if (!session) return;
    try {
      if (this.storage.isEncryptionAvailable()) {
        this.writeFile(this.storage.encryptString(session));
        return;
      }
      if (__SIDERALE_ALLOW_PLAINTEXT__) {
        // Test bundle only: the production build compiles this branch (and the
        // encode helper it references) out.
        this.logger?.warn('security', 'DPAPI unavailable: saving the Telegram session as PLAIN (test-only compile-time fallback)');
        this.writeFile(encodePlaintextSession(session));
        return;
      }
      // Never persist a plaintext auth key in production: the user will have to
      // log in again on the next start, but their data is not at risk.
      this.logger?.warn('security', 'DPAPI unavailable: Telegram session not persisted (no plaintext fallback); login required next start');
    } catch (error) {
      this.logger?.warn('security', `Unable to save Telegram session: ${String(error)}`);
    }
  }

  async clear(): Promise<void> {
    this.deleteFile();
  }

  private writeFile(data: Buffer): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      /* chmod is best effort on some filesystems */
    }
    fs.renameSync(tmp, this.file);
  }

  private deleteFile(): void {
    try {
      if (fs.existsSync(this.file)) fs.unlinkSync(this.file);
    } catch {
      /* ignore */
    }
  }
}
