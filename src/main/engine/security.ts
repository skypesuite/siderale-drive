// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import type { SecurityState } from '../../shared/types';
import { createVault, exportRecoveryFile, fingerprintKey, parseRecoveryFile, verifyVault, type VaultDescriptor } from './crypto';

interface VaultFile extends VaultDescriptor {
  recoveryExported?: boolean;
}

/** File name of the recovery key that 1.0.x/1.1.0 used to write inside the data dir. */
const LEGACY_RECOVERY_FILE = 'SideraleDrive-RecoveryKey.json';

/** Result of {@link SecurityService.exportRecoveryTo}. */
export interface RecoveryExportResult {
  /** Absolute path where the recovery JSON was written (the caller-chosen target). */
  path: string;
  /**
   * True when a legacy recovery file (`SideraleDrive-RecoveryKey.json`) was still
   * present in the app data directory at export time and the target is a
   * different path. The legacy file is deliberately left untouched: the caller
   * (main-process IPC after `dialog.showSaveDialog`) must ask the user and then
   * call `moveLegacyRecoveryTo()` or `deleteLegacyRecovery()`.
   */
  replacedOldFile: boolean;
}

/**
 * Manages the optional client-side encryption vault. The AES key is only held
 * in memory while unlocked; the salt/check descriptor is stored on disk so the
 * passphrase can be verified without ever storing the key or passphrase.
 *
 * Recovery-key export contract (1.1.0):
 * - `exportRecoveryTo(targetPath)` is the **only** user-facing export path: it
 *   writes the recovery JSON exactly to the caller-chosen path (typically the
 *   file chosen in `dialog.showSaveDialog`), never to the app data directory.
 * - `exportRecovery()` is kept only for backward compatibility (tests and the
 *   current backend wiring); it still writes the legacy file in the data dir and
 *   must not be used as the final UI flow.
 * - The legacy data-dir file is never deleted silently by an export: detection
 *   is reported via `replacedOldFile` / `hasLegacyRecovery()` and the caller
 *   decides with `moveLegacyRecoveryTo()` / `deleteLegacyRecovery()`.
 */
export class SecurityService {
  private readonly file: string;
  private descriptor: VaultFile | null = null;
  private key: Buffer | null = null;

  constructor(
    private readonly dataDir: string,
    private readonly logger: { info(scope: string, msg: string): void; warn(scope: string, msg: string): void },
    private encryptionEnabled: () => boolean,
    private setEncryptionEnabled: (enabled: boolean) => void,
  ) {
    this.file = path.join(dataDir, 'vault.json');
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as VaultFile;
      if (parsed.version === 1 && typeof parsed.salt === 'string' && typeof parsed.check === 'string') {
        this.descriptor = parsed;
      }
    } catch (error) {
      this.logger.warn('security', `Unable to read vault descriptor: ${String(error)}`);
    }
  }

  private persist(): void {
    if (!this.descriptor) {
      try {
        if (fs.existsSync(this.file)) fs.unlinkSync(this.file);
      } catch {
        /* ignore */
      }
      return;
    }
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.descriptor, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  state(): SecurityState & { locked: boolean } {
    const enabled = this.encryptionEnabled();
    return {
      encryptionEnabled: enabled,
      passphraseSet: Boolean(this.descriptor),
      recoveryExported: Boolean(this.descriptor?.recoveryExported),
      keyFingerprint: this.descriptor?.fingerprint ?? null,
      locked: enabled && !this.key,
    };
  }

  getKey(): Buffer | null {
    return this.key;
  }

  create(passphrase: string): void {
    if (this.descriptor) {
      if (!this.unlock(passphrase)) throw new Error('E_PASSPHRASE_WRONG');
      return;
    }
    const { descriptor, key } = createVault(passphrase);
    this.descriptor = { ...descriptor, recoveryExported: false };
    this.key = key;
    this.persist();
    this.setEncryptionEnabled(true);
    this.logger.info('security', 'Encryption vault created');
  }

  unlock(passphrase: string): boolean {
    if (!this.descriptor) return false;
    const key = verifyVault(passphrase, this.descriptor);
    if (!key) return false;
    this.key = key;
    return true;
  }

  lock(): void {
    this.key = null;
  }

  verify(passphrase: string): boolean {
    if (!this.descriptor) return false;
    return verifyVault(passphrase, this.descriptor) !== null;
  }

  /** Disabling is refused while encrypted files still exist, to avoid data loss. */
  disable(passphrase: string, encryptedFileCount: number): void {
    if (!this.verify(passphrase)) throw new Error('E_PASSPHRASE_WRONG');
    if (encryptedFileCount > 0) throw new Error('E_ENCRYPTED_FILES_EXIST');
    this.descriptor = null;
    this.key = null;
    this.persist();
    this.setEncryptionEnabled(false);
    this.logger.info('security', 'Encryption vault removed');
  }

  /**
   * Exports the recovery JSON to an explicit caller-chosen path, never to the
   * app data directory. The parent directory is created if missing and the file
   * is written with `0600` permissions (best effort on Windows, where ACLs
   * apply; the `mode` is still requested by the open call).
   *
   * The key comes from memory when the vault is unlocked; otherwise the
   * passphrase is required (`E_VAULT_LOCKED` / `E_PASSPHRASE_WRONG`), exactly
   * like {@link exportRecovery}. Throws `E_VAULT_MISSING` when no vault exists
   * and `E_INVALID_TARGET_PATH` for an empty/non-string target.
   */
  exportRecoveryTo(targetPath: string, passphrase?: string): RecoveryExportResult {
    if (!this.descriptor) throw new Error('E_VAULT_MISSING');
    if (typeof targetPath !== 'string' || targetPath.trim() === '') throw new Error('E_INVALID_TARGET_PATH');
    const target = path.resolve(targetPath);
    const legacy = path.resolve(this.legacyRecoveryPath());
    // Snapshot before writing: if the user chose exactly the legacy path, the
    // export supersedes the old file and there is nothing left to ask about.
    const legacyPresent = target !== legacy && this.hasLegacyRecovery();
    const key = this.resolveExportKey(passphrase);
    const recovery = exportRecoveryFile(this.descriptor, key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(recovery, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      /* chmod is best effort on some filesystems */
    }
    this.descriptor.recoveryExported = true;
    this.persist();
    this.logger.info('security', `Recovery key exported to ${target}`);
    return { path: target, replacedOldFile: legacyPresent };
  }

  /** Absolute path of the legacy recovery file stored inside the data dir. */
  legacyRecoveryPath(): string {
    return path.join(this.dataDir, LEGACY_RECOVERY_FILE);
  }

  /** True when the legacy recovery file still exists inside the data dir. */
  hasLegacyRecovery(): boolean {
    try {
      return fs.existsSync(this.legacyRecoveryPath());
    } catch {
      return false;
    }
  }

  /**
   * Moves the legacy recovery file to an explicit caller-chosen path (the user
   * was asked and chose "move"). Returns false when there is nothing to move.
   */
  moveLegacyRecoveryTo(targetPath: string): boolean {
    if (!this.hasLegacyRecovery()) return false;
    if (typeof targetPath !== 'string' || targetPath.trim() === '') throw new Error('E_INVALID_TARGET_PATH');
    const legacy = this.legacyRecoveryPath();
    const target = path.resolve(targetPath);
    if (target === path.resolve(legacy)) return false;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      fs.renameSync(legacy, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
      // Cross-device move: copy + remove the source only after a successful copy.
      fs.copyFileSync(legacy, target);
      try {
        fs.chmodSync(target, 0o600);
      } catch {
        /* best effort */
      }
      fs.unlinkSync(legacy);
    }
    this.logger.info('security', `Legacy recovery key moved to ${target}`);
    return true;
  }

  /**
   * Deletes the legacy recovery file from the data dir (the user was asked and
   * chose "delete"). Returns false when there is nothing to delete.
   */
  deleteLegacyRecovery(): boolean {
    if (!this.hasLegacyRecovery()) return false;
    try {
      fs.unlinkSync(this.legacyRecoveryPath());
      this.logger.info('security', 'Legacy recovery key deleted from the data directory');
      return true;
    } catch (error) {
      this.logger.warn('security', `Unable to delete the legacy recovery key: ${String(error)}`);
      return false;
    }
  }

  /** Key used by both export entry points: in-memory when unlocked, else passphrase. */
  private resolveExportKey(passphrase?: string): Buffer {
    let key = this.key;
    if (!key) {
      if (!passphrase) throw new Error('E_VAULT_LOCKED');
      if (!this.descriptor) throw new Error('E_VAULT_MISSING');
      key = verifyVault(passphrase, this.descriptor);
      if (!key) throw new Error('E_PASSPHRASE_WRONG');
      this.key = key;
    }
    return key;
  }

  /**
   * Legacy export entry point: writes `SideraleDrive-RecoveryKey.json` inside the
   * app data dir. Kept for backward compatibility with existing tests/backend
   * wiring; the user-facing 1.1.0 flow must use {@link exportRecoveryTo}.
   *
   * @deprecated use {@link exportRecoveryTo}
   */
  exportRecovery(passphrase?: string): string {
    if (!this.descriptor) throw new Error('E_VAULT_MISSING');
    // The app keeps the vault key in memory while unlocked, so exporting the
    // recovery file from the running (unlocked) app does not need the
    // passphrase again. When locked, the passphrase is required.
    const key = this.resolveExportKey(passphrase);
    const recovery = exportRecoveryFile(this.descriptor, key);
    const file = this.legacyRecoveryPath();
    fs.writeFileSync(file, JSON.stringify(recovery, null, 2), { encoding: 'utf8', mode: 0o600 });
    this.descriptor.recoveryExported = true;
    this.persist();
    this.logger.info('security', `Recovery key exported to ${file}`);
    return file;
  }

  importRecovery(file: string): void {
    const parsed = parseRecoveryFile(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (!parsed) throw new Error('E_INVALID_RECOVERY_FILE');
    this.descriptor = { ...parsed.descriptor, recoveryExported: true };
    this.key = parsed.key;
    this.persist();
    this.setEncryptionEnabled(true);
  }

  fingerprint(): string | null {
    if (!this.descriptor) return null;
    return this.descriptor.fingerprint || (this.key ? fingerprintKey(this.key) : null);
  }

  get hasVault(): boolean {
    return Boolean(this.descriptor);
  }
}
