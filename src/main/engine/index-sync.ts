// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { LogEntry } from '../../shared/types';
import { encryptPayload, decryptPayload, indexAad } from './crypto';
import { IndexStore, type SerializedIndex } from './index-store';
import type { RemoteStore } from './remote';

export interface IndexSyncOptions {
  index: IndexStore;
  remote: RemoteStore;
  dataDir: string;
  logger: {
    info(scope: string, msg: string): void;
    warn(scope: string, msg: string): void;
    error(scope: string, msg: string, err?: unknown): void;
  };
  isOnline(): boolean;
  encryptionKey(): Buffer | null;
  encryptionEnabled(): boolean;
  onMerged(): void;
  onLog?(entry: LogEntry): void;
}

/**
 * Keeps the local index and the copy stored in the Telegram drive channel in
 * sync. The remote copy is gunzipped JSON, encrypted when the vault is enabled,
 * and rotated (latest few generations kept) so another PC can restore the tree.
 */
export class IndexSync {
  private timer: NodeJS.Timeout | null = null;
  private pushing = false;
  private pulling = false;
  private dirty = false;
  private pushDebounce: NodeJS.Timeout | null = null;

  constructor(private readonly opts: IndexSyncOptions) {}

  start(): void {
    this.timer = setInterval(() => {
      void this.pull().catch((error) => this.opts.logger.warn('index-sync', `Pull failed: ${String(error)}`));
      if (this.dirty) void this.push().catch((error) => this.opts.logger.warn('index-sync', `Push failed: ${String(error)}`));
    }, 60_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pushDebounce) clearTimeout(this.pushDebounce);
    this.timer = null;
    this.pushDebounce = null;
  }

  markDirty(): void {
    this.dirty = true;
    if (this.pushDebounce) clearTimeout(this.pushDebounce);
    this.pushDebounce = setTimeout(() => {
      void this.push().catch((error) => this.opts.logger.warn('index-sync', `Scheduled push failed: ${String(error)}`));
    }, 8000);
  }

  /** True when the local index has un-pushed changes (or a merge marked it dirty). */
  hasPendingChanges(): boolean {
    return this.dirty;
  }

  private encode(): Buffer {
    const json = JSON.stringify(this.opts.index.toRemote());
    const gz = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 6 });
    if (this.opts.encryptionEnabled()) {
      const key = this.opts.encryptionKey();
      if (!key) throw new Error('E_VAULT_LOCKED');
      return encryptPayload(gz, key, indexAad(this.opts.index.generation + 1));
    }
    return gz;
  }

  private decode(data: Buffer, generation: number): SerializedIndex | null {
    let gz: Buffer | null = null;
    try {
      gz = zlib.gunzipSync(data);
    } catch {
      const key = this.opts.encryptionKey();
      if (!key) return null;
      try {
        gz = zlib.gunzipSync(decryptPayload(data, key, indexAad(generation)));
      } catch {
        return null;
      }
    }
    return IndexStore.decodeRemote(gz);
  }

  async pull(): Promise<boolean> {
    if (!this.opts.isOnline() || this.pulling) return false;
    const channelId = this.opts.index.driveChannelId;
    if (!channelId) return false;
    this.pulling = true;
    try {
      const messages = await this.opts.remote.listIndexMessages(channelId);
      const latest = messages[0];
      if (!latest || latest.generation <= this.opts.index.generation) return false;
      const data = await this.opts.remote.downloadIndexMessage({
        channelId,
        messageId: latest.messageId,
        size: latest.size,
      });
      const parsed = this.decode(data, latest.generation);
      if (!parsed) {
        this.opts.logger.warn('index-sync', 'Remote index could not be decoded (wrong key?)');
        return false;
      }
      const result = this.opts.index.mergeRemote(parsed);
      this.opts.index.setGeneration(latest.generation);
      this.opts.index.save();
      this.opts.logger.info(
        'index-sync',
        `Merged remote index gen ${latest.generation}: +${result.added} ~${result.updated} conflicts=${result.conflicts}`,
      );
      this.opts.onMerged();
      return result.added + result.updated > 0;
    } finally {
      this.pulling = false;
    }
  }

  async push(force = false): Promise<void> {
    if (!this.opts.isOnline() || this.pushing) return;
    if (!this.dirty && !force) return;
    const channelId = this.opts.index.driveChannelId;
    if (!channelId) return;
    this.pushing = true;
    try {
      const generation = this.opts.index.generation + 1;
      const data = this.encode();
      await this.opts.remote.uploadIndex(channelId, generation, this.opts.index.deviceId, data);
      this.opts.index.setGeneration(generation);
      this.opts.index.save();
      this.dirty = false;
      this.opts.logger.info('index-sync', `Uploaded index generation ${generation} (${data.length} bytes)`);
      const messages = await this.opts.remote.listIndexMessages(channelId);
      const stale = messages.filter((m) => m.generation < generation - 2).map((m) => m.messageId);
      if (stale.length > 0) await this.opts.remote.deleteMessages(channelId, stale);
    } finally {
      this.pushing = false;
    }
  }
}
