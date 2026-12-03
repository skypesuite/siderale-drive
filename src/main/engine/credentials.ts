// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { CredentialsState } from '../../shared/types';

export interface Credentials {
  apiId: number;
  apiHash: string;
}

/**
 * Resolves the Telegram API credentials. Precedence:
 *   1. user-provided credentials (encrypted with DPAPI in the app data dir);
 *   2. credentials injected at build time from .env.local (never committed).
 * The api_hash is never written to logs or the index.
 */
export class CredentialsService {
  private readonly customFile: string;
  private custom: Credentials | null = null;

  constructor(
    private readonly dataDir: string,
    private readonly bundled: Credentials | null,
    private readonly logger: { warn(scope: string, msg: string): void; info(scope: string, msg: string): void },
  ) {
    this.customFile = path.join(dataDir, 'credentials.bin');
    this.loadCustom();
  }

  private loadCustom(): void {
    try {
      if (!fs.existsSync(this.customFile)) return;
      const raw = fs.readFileSync(this.customFile);
      const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
      const parsed = JSON.parse(text) as Credentials;
      if (Number.isInteger(parsed.apiId) && parsed.apiId > 0 && /^[a-f0-9]{32}$/i.test(parsed.apiHash)) {
        this.custom = { apiId: parsed.apiId, apiHash: parsed.apiHash };
      }
    } catch (error) {
      this.logger.warn('credentials', `Unable to read custom credentials: ${String(error)}`);
    }
  }

  resolve(): Credentials | null {
    if (this.custom) return this.custom;
    if (this.bundled) return this.bundled;
    return null;
  }

  state(): CredentialsState {
    const resolved = this.resolve();
    return {
      configured: Boolean(resolved),
      source: this.custom ? 'custom' : this.bundled ? 'bundled' : 'none',
      apiIdMasked: resolved ? `${String(resolved.apiId).slice(0, 2)}••••${String(resolved.apiId).slice(-2)}` : null,
      buildHasKey: Boolean(this.bundled),
    };
  }

  async set(apiId: number, apiHash: string): Promise<CredentialsState> {
    if (!Number.isInteger(apiId) || apiId <= 0) throw new Error('E_INVALID_API_ID');
    if (!/^[a-f0-9]{32}$/i.test(apiHash)) throw new Error('E_INVALID_API_HASH');
    this.custom = { apiId, apiHash };
    const payload = JSON.stringify(this.custom);
    const data = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(payload)
      : Buffer.from(payload, 'utf8');
    fs.writeFileSync(this.customFile, data, { mode: 0o600 });
    this.logger.info('credentials', 'Custom Telegram API credentials saved (encrypted)');
    return this.state();
  }

  async clear(): Promise<CredentialsState> {
    this.custom = null;
    try {
      if (fs.existsSync(this.customFile)) fs.unlinkSync(this.customFile);
    } catch {
      /* ignore */
    }
    return this.state();
  }

  /** For tests only: the bundled key is never printed. */
  hasBundledKey(): boolean {
    return Boolean(this.bundled);
  }
}
