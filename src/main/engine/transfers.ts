// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DeletionState, Settings, TransferRecord, TransferStatus } from '../../shared/types';
import { secureDeleteFile, type ChunkCache } from './cache';
import { chunkCount, DEFAULT_CHUNK_SIZE, sha256Buffer } from './chunker';
import { chunkAad, encryptPayload } from './crypto';
import type { ChunkRef, DriveNode, IndexStore } from './index-store';
import { ThroughputLimiter } from './limits';
import type { RemoteStore } from './remote';

interface UploadJob {
  id: string;
  nodeId: string;
  status: TransferStatus;
  size: number;
  transferred: number;
  chunksTotal: number;
  chunksDone: number;
  createdAt: number;
  updatedAt: number;
  errorCode: string | null;
  retryCount: number;
  speedBps: number;
  paused: boolean;
  canceled: boolean;
}

/**
 * Persistent remote-deletion job. There is no attempt cap: Telegram FLOOD_WAIT
 * and network failures are retried forever with exponential backoff, so a file
 * deleted while offline is really erased from the server once the connection
 * comes back. `lastError` only carries a stable code, never a file name/path.
 */
interface DeleteJob {
  id: string;
  channelId: string;
  messageIds: number[];
  attempts: number;
  lastError: string | null;
  nextAttemptAt: number;
  createdAt: number;
}

interface TransferDb {
  jobs: UploadJob[];
  deletions: DeleteJob[];
  /** Last stable error code of the deletion queue (survives a restart). */
  lastDeletionError?: string | null;
}

export interface TransferManagerOptions {
  index: IndexStore;
  remote: RemoteStore;
  dataDir: string;
  /** Chunk cache to purge when files/messages are permanently deleted. */
  cache?: ChunkCache;
  /**
   * Permanent deletion of a whole node (files/folders + Telegram data) using
   * the provider's single deletion pipeline. When omitted, a self-contained
   * local fallback is used (unit tests).
   */
  deleteNode?(nodeId: string): boolean | Promise<boolean>;
  /** Chunk size override (tests use a small value to exercise multi-part files). */
  chunkSize?: number;
  /** Deletion retry backoff: base 2s, capped at 60s (tests override it). */
  deletionRetryBaseMs?: number;
  deletionRetryMaxMs?: number;
  logger: {
    info(scope: string, msg: string): void;
    warn(scope: string, msg: string): void;
    error(scope: string, msg: string, err?: unknown): void;
    /** Stable salted anonymous id; falls back to an unsalted hash in tests. */
    anon?(token: string): string;
  };
  settings(): Settings;
  encryptionKey(): Buffer | null;
  onProgress(records: TransferRecord[]): void;
  onToast(kind: 'success' | 'warning' | 'error' | 'info', messageKey: string): void;
  onStructureChanged(): void;
}

const MAX_HISTORY = 120;
const STAGING_GRACE_COMPLETED_MS = 10 * 60 * 1000;
const DELETION_RETRY_BASE_MS = 2000;
const DELETION_RETRY_MAX_MS = 60_000;

/** Anonymous node reference for logs: never a name, id or path. */
function anonRef(logger: { anon?(token: string): string }, id: string): string {
  if (logger.anon) return logger.anon(id);
  return `anon-${crypto.createHash('sha256').update(id).digest('hex').slice(0, 8)}`;
}

/** Maps any remote error to a stable code that can never contain names/paths. */
export function stableErrorCode(error: unknown): string {
  const raw = errorCodeOf(error);
  if (/^E_[A-Z][A-Z0-9_]*$/.test(raw)) return raw;
  const text = `${(error as { errorMessage?: string; message?: string })?.errorMessage ?? ''} ${
    (error as { message?: string })?.message ?? ''
  }`;
  if (/FLOOD/i.test(text)) return 'E_FLOOD_WAIT';
  if (/AUTH|SESSION|UNAUTHORIZED|USER_DEACTIVATED/i.test(text)) return 'E_NOT_AUTHENTICATED';
  if (/ECONN|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|network|socket/i.test(text)) return 'E_NETWORK';
  return 'E_REMOTE_DELETE_FAILED';
}

export async function ensureDriveChannel(
  index: IndexStore,
  remote: RemoteStore,
  settings: Settings,
): Promise<string> {
  const storedId = index.driveChannelId;
  if (storedId) {
    if (index.driveChannelAccessHash) remote.registerChannelAccess?.(storedId, index.driveChannelAccessHash);
    const resolvable = remote.resolveRemoteChannel ? await remote.resolveRemoteChannel(storedId).catch(() => false) : true;
    if (resolvable) return storedId;

    // The stored channel is no longer resolvable with this session (e.g. after
    // a logout/login Telegram did not return it in the dialog list and no
    // access hash had been persisted yet). Try to adopt a channel with the
    // configured title; otherwise create a fresh one.
    const channels = await remote.listChannels().catch(() => []);
    const wanted = (settings.channelTitle || 'Siderale Drive').trim();
    const adopted =
      channels.find((channel) => channel.title === wanted) ??
      channels.find((channel) => channel.title.toLowerCase().includes('siderale'));
    if (adopted) {
      index.setDriveChannelId(adopted.id);
      index.setDriveChannelAccessHash(adopted.accessHash ?? null);
      index.save();
      return adopted.id;
    }
    const replacement = await remote.ensureDriveChannel(
      wanted,
      'Siderale Drive storage - do not delete',
    );
    index.setDriveChannelId(replacement.id);
    index.setDriveChannelAccessHash(replacement.accessHash ?? null);
    index.save();
    return replacement.id;
  }
  const channel = await remote.ensureDriveChannel(settings.channelTitle, 'Siderale Drive storage - do not delete');
  index.setDriveChannelId(channel.id);
  index.setDriveChannelAccessHash(channel.accessHash ?? null);
  index.save();
  return channel.id;
}

export class TransferManager {
  private jobs: UploadJob[] = [];
  private deletions: DeleteJob[] = [];
  private lastDeletionError: string | null = null;
  private readonly file: string;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private started = false;
  private pumping = false;
  private readonly active = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private wakeTimer: NodeJS.Timeout | null = null;
  private lastEmit = 0;
  private readonly speedLimiter: ThroughputLimiter;

  constructor(private readonly opts: TransferManagerOptions) {
    this.file = path.join(opts.dataDir, 'transfers.json');
    this.retryBaseMs = Math.max(10, opts.deletionRetryBaseMs ?? DELETION_RETRY_BASE_MS);
    this.retryMaxMs = Math.max(this.retryBaseMs, opts.deletionRetryMaxMs ?? DELETION_RETRY_MAX_MS);
    this.speedLimiter = new ThroughputLimiter(() => Math.max(0, Number(this.opts.settings().speedLimitKBps) || 0) * 1024);
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const db = JSON.parse(fs.readFileSync(this.file, 'utf8')) as TransferDb;
      this.jobs = (db.jobs ?? []).map((job) => ({
        ...job,
        paused: false,
        canceled: false,
        status: job.status === 'running' ? 'queued' : job.status,
        speedBps: 0,
      }));
      // Deletion queue survives restarts: every not-yet-deleted message stays
      // queued and is retried by the next `start()`.
      this.deletions = (db.deletions ?? [])
        .filter((job) => job && Array.isArray(job.messageIds) && job.messageIds.length > 0 && typeof job.channelId === 'string')
        .map((job) => ({
          id: typeof job.id === 'string' ? job.id : crypto.randomUUID(),
          channelId: job.channelId,
          messageIds: job.messageIds.filter((id) => typeof id === 'number'),
          attempts: Number(job.attempts) || 0,
          lastError: typeof job.lastError === 'string' ? job.lastError : null,
          nextAttemptAt: Number(job.nextAttemptAt) || 0,
          createdAt: Number(job.createdAt) || Date.now(),
        }));
      this.lastDeletionError = db.lastDeletionError ?? this.deletions.at(-1)?.lastError ?? null;
    } catch {
      /* fresh queue */
    }
  }

  private save(): void {
    const db: TransferDb = {
      jobs: this.jobs.slice(-MAX_HISTORY),
      deletions: this.deletions,
      lastDeletionError: this.lastDeletionError,
    };
    try {
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(db), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (error) {
      this.opts.logger.warn('transfers', `Unable to persist queue (${stableErrorCode(error)})`);
    }
  }

  start(): void {
    this.started = true;
    for (const node of this.opts.index.pendingUploads()) this.enqueue(node.id);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => void this.pump(), 1500);
    void this.pump();
  }

  stop(): void {
    this.started = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.wakeTimer = null;
  }

  /** Number of Telegram messages still waiting to be deleted (UI banner). */
  pendingDeletionCount(): number {
    return this.deletions.reduce((total, job) => total + job.messageIds.length, 0);
  }

  /** Privacy-safe queue status exposed to the UI and to `drive.deletionState`. */
  deletionState(): DeletionState {
    const pending = this.pendingDeletionCount();
    return { pending, lastError: pending > 0 ? this.lastDeletionError : null };
  }

  /** Up to two concurrent upload jobs (Settings.uploadConcurrency); chunks of one file stay sequential. */
  private uploadConcurrency(): number {
    const value = Math.floor(Number(this.opts.settings().uploadConcurrency));
    if (!Number.isFinite(value)) return 1;
    return Math.min(2, Math.max(1, value));
  }

  enqueue(nodeId: string): void {
    const existing = this.jobs.find((job) => job.nodeId === nodeId && job.status !== 'completed' && job.status !== 'canceled' && job.status !== 'failed');
    if (existing) return;
    const node = this.opts.index.get(nodeId);
    if (!node) return;
    const job: UploadJob = {
      id: crypto.randomUUID(),
      nodeId,
      status: 'queued',
      size: node.size,
      transferred: 0,
      chunksTotal: Math.max(1, chunkCount(node.size, this.opts.chunkSize ?? DEFAULT_CHUNK_SIZE)),
      chunksDone: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      errorCode: null,
      retryCount: 0,
      speedBps: 0,
      paused: false,
      canceled: false,
    };
    this.jobs.push(job);
    this.jobs = this.jobs.slice(-MAX_HISTORY);
    this.save();
    this.emit(true);
    if (this.started) void this.pump();
  }

  private async pump(): Promise<void> {
    if (!this.started || this.pumping) return;
    this.pumping = true;
    try {
      await this.drainDeletion();
      // Fill the upload slots. Each runJob keeps the chunks of its own file in
      // order; different files can proceed in parallel.
      while (true) {
        if (this.active.size >= this.uploadConcurrency()) break;
        const job = this.jobs.find(
          (candidate) =>
            candidate.status === 'queued' && !candidate.paused && !candidate.canceled && !this.active.has(candidate.id),
        );
        if (!job) break;
        this.active.add(job.id);
        void this.runJob(job).finally(() => {
          this.active.delete(job.id);
          this.schedulePump(25);
        });
      }
    } finally {
      this.pumping = false;
    }
    this.scheduleDeletionRetry();
  }

  private scheduleDeletionRetry(): void {
    if (this.deletions.length === 0) return;
    const now = Date.now();
    let delay = this.retryMaxMs;
    for (const job of this.deletions) {
      delay = Math.min(delay, Math.max(0, (job.nextAttemptAt || 0) - now));
    }
    this.scheduleRetry(Math.max(250, delay));
  }

  private async drainDeletion(): Promise<void> {
    for (const job of [...this.deletions]) {
      await this.processDeletion(job);
    }
  }

  private schedulePump(delayMs = 0): void {
    if (!this.started || this.wakeTimer) return;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      void this.pump();
    }, Math.max(0, delayMs));
  }

  private scheduleRetry(ms: number): void {
    this.schedulePump(ms);
  }

  private async processDeletion(job: DeleteJob): Promise<void> {
    if ((job.nextAttemptAt || 0) > Date.now()) return;
    try {
      await this.opts.remote.deleteMessages(job.channelId, job.messageIds);
      this.deletions = this.deletions.filter((candidate) => candidate.id !== job.id);
      if (this.deletions.length === 0) this.lastDeletionError = null;
      // A read that was in flight during the deletion may have re-cached a chunk:
      // purge those message ids again once Telegram confirmed the delete.
      this.opts.cache?.deleteByMessageIds(job.messageIds);
      this.save();
      this.opts.logger.info(
        'transfers',
        `Remote deletion completed: ${job.messageIds.length} message(s) (attempts: ${job.attempts + 1})`,
      );
    } catch (error) {
      // Unlimited retry: never discard a deletion job because of network or
      // FLOOD_WAIT errors. Backoff is 2s, 4s, 8s ... capped at 60s and always
      // respects Telegram's requested FLOOD_WAIT delay.
      job.attempts += 1;
      const code = stableErrorCode(error);
      job.lastError = code;
      this.lastDeletionError = code;
      const floodMs = (floodSecondsOf(error) ?? 0) * 1000;
      const backoff = Math.min(this.retryMaxMs, this.retryBaseMs * 2 ** Math.min(job.attempts - 1, 20));
      const waitMs = Math.max(floodMs, backoff);
      job.nextAttemptAt = Date.now() + waitMs;
      this.save();
      this.opts.logger.warn(
        'transfers',
        `Remote deletion retry in ${Math.ceil(waitMs / 1000)}s (${code}, attempt ${job.attempts})`,
      );
    }
  }

  private async resolveChannel(node: DriveNode): Promise<string> {
    const settings = this.opts.settings();
    if (settings.topLevelChannelsEnabled) {
      let cursor: DriveNode = node;
      let guard = 0;
      while (cursor.parentId && cursor.parentId !== 'root' && guard++ < 256) {
        const parent = this.opts.index.get(cursor.parentId);
        if (!parent) break;
        cursor = parent;
      }
      if (cursor.id !== node.id || node.type === 'folder') {
        if (cursor.channelId) return cursor.channelId;
        if (!cursor.channelId) {
          const channel = await this.opts.remote.createFolderChannel(`${cursor.name} · Siderale`);
          cursor.channelId = channel.id;
          this.opts.index.save();
          return channel.id;
        }
      }
      if (node.channelId) return node.channelId;
    }
    return ensureDriveChannel(this.opts.index, this.opts.remote, settings);
  }

  private async runJob(job: UploadJob): Promise<void> {
    const node = this.opts.index.get(job.nodeId);
    if (!node || node.deleted) {
      this.finishJob(job, 'canceled', 'E_NODE_MISSING');
      return;
    }
    const staging = node.stagingPath;
    if (!staging || !fs.existsSync(staging)) {
      this.failJob(job, node, 'E_STAGING_MISSING');
      return;
    }
    job.status = 'running';
    job.errorCode = null;
    this.emit(true);
    const started = Date.now();
    let handle: fs.promises.FileHandle | null = null;
    try {
      const channelId = await this.resolveChannel(node);
      node.channelId = channelId;
      const chunkSize = this.opts.chunkSize ?? DEFAULT_CHUNK_SIZE;
      const total = Math.max(1, chunkCount(node.size, chunkSize));
      job.chunksTotal = total;
      const existing = new Map(node.chunks.map((ref) => [ref.index, ref]));
      const hash = crypto.createHash('sha256');
      handle = await fs.promises.open(staging, 'r');
      let transferred = 0;
      const encrypted = node.encrypted;
      const key = encrypted ? this.opts.encryptionKey() : null;
      if (encrypted && !key) throw new Error('E_VAULT_LOCKED');
      for (let index = 0; index < total; index++) {
        if (job.canceled) {
          this.finishJob(job, 'canceled');
          return;
        }
        while (job.paused && !job.canceled) {
          await new Promise((r) => setTimeout(r, 400));
        }
        const offset = index * chunkSize;
        const length = Math.min(chunkSize, node.size - offset);
        const buffer = Buffer.allocUnsafe(length);
        let read = 0;
        while (read < length) {
          const result = await handle.read(buffer, read, length - read, offset + read);
          if (result.bytesRead === 0) break;
          read += result.bytesRead;
        }
        const plain = read === length ? buffer : buffer.subarray(0, read);
        hash.update(plain);
        const ref = existing.get(index);
        if (ref) {
          transferred += ref.size;
          job.transferred = transferred;
          job.chunksDone = Math.max(job.chunksDone, index + 1);
          continue;
        }
        const sha = sha256Buffer(plain);
        const payload = encrypted && key ? encryptPayload(plain, key, chunkAad(node.id, index)) : plain;
        const fileName = `${node.name.replace(/[^\w.-]/g, '_')}.sdr${index}`;
        const caption = `SDR:${node.id}:${index}:${plain.length}:${sha}`;
        // Settings.speedLimitKBps: throttle the average upload throughput. The
        // reserved size is the on-the-wire payload, so encryption overhead is
        // accounted for.
        const throttleMs = this.speedLimiter.reserve(payload.length);
        if (throttleMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, throttleMs));
          if (job.canceled) {
            this.finishJob(job, 'canceled');
            return;
          }
        }
        const uploaded = await this.withFloodRetry(() =>
          this.opts.remote.uploadBuffer(channelId, payload, fileName, caption, (sent) => {
            const ratio = payload.length > 0 ? Math.min(1, sent / payload.length) : 1;
            job.transferred = Math.min(node.size, transferred + Math.floor(plain.length * ratio));
            job.updatedAt = Date.now();
            this.emit();
          }),
        );
        // The node/file may have been deleted while this chunk was uploading:
        // never write it back into a tombstoned node, delete it from Telegram
        // instead (the file was removed by the permanent-deletion pipeline).
        const currentNode = this.opts.index.get(job.nodeId);
        if (job.canceled || !currentNode || currentNode.deleted) {
          this.enqueueDeletion(channelId, [uploaded.messageId]);
          this.opts.cache?.deleteByMessageIds([uploaded.messageId]);
          this.finishJob(job, 'canceled', 'E_CANCELED');
          return;
        }
        const chunkRef: ChunkRef = {
          index,
          messageId: uploaded.messageId,
          size: payload.length,
          plainSize: plain.length,
          sha256: sha,
          encrypted,
        };
        transferred += payload.length;
        job.transferred = Math.min(node.size, transferred);
        job.chunksDone = index + 1;
        job.updatedAt = Date.now();
        node.chunks = [...node.chunks.filter((c) => c.index !== index), chunkRef].sort((a, b) => a.index - b.index);
        this.opts.index.updateFile(node.id, { chunks: node.chunks, status: 'uploading', channelId });
        this.opts.index.save();
        this.emit(true);
        await new Promise((r) => setTimeout(r, 250));
      }
      const sha256 = hash.digest('hex');
      this.opts.index.updateFile(node.id, {
        status: 'ready',
        sha256,
        chunks: [...node.chunks].sort((a, b) => a.index - b.index),
        stagingPath: null,
        size: node.size,
      });
      this.opts.index.save();
      // The staging copy is plaintext user data: overwrite the first/last block
      // before unlinking (best effort, see secureDeleteFile).
      secureDeleteFile(staging);
      job.status = 'completed';
      job.transferred = node.size;
      job.chunksDone = total;
      job.speedBps = 0;
      job.updatedAt = Date.now();
      this.save();
      this.emit(true);
      this.opts.onStructureChanged();
      this.opts.onToast('success', 'toast.uploadComplete');
      this.opts.logger.info(
        'transfers',
        `Upload complete: node ${anonRef(this.opts.logger, node.id)} (${node.size} bytes)`,
      );
    } catch (error) {
      const code = errorCodeOf(error);
      if (code === 'E_FLOOD_WAIT' || code === 'E_NETWORK' || code === 'E_NOT_AUTHENTICATED') {
        job.retryCount += 1;
        if (job.retryCount <= 6) {
          job.status = 'queued';
          job.errorCode = code;
          this.save();
          this.emit(true);
          const wait = floodSecondsOf(error) ?? Math.min(60, 5 * job.retryCount);
          this.opts.logger.warn('transfers', `Upload retry in ${wait}s (${code})`);
          await new Promise((r) => setTimeout(r, wait * 1000));
          return;
        }
      }
      this.failJob(job, node, code);
    } finally {
      if (handle) {
        try {
          await handle.close();
        } catch {
          /* ignore */
        }
      }
    }
  }

  private async withFloodRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await fn();
      } catch (error) {
        const code = errorCodeOf(error);
        if (code !== 'E_FLOOD_WAIT') throw error;
        const wait = floodSecondsOf(error) ?? 10;
        this.opts.logger.warn('transfers', `Telegram FLOOD_WAIT: waiting ${wait}s`);
        await new Promise((r) => setTimeout(r, wait * 1000));
      }
    }
    throw new Error('E_FLOOD_WAIT');
  }

  private failJob(job: UploadJob, node: DriveNode, code: string): void {
    job.status = 'failed';
    job.errorCode = code;
    job.updatedAt = Date.now();
    job.speedBps = 0;
    this.opts.index.updateFile(node.id, { status: 'error', errorCode: code });
    this.opts.index.save();
    this.save();
    this.emit(true);
    this.opts.logger.error('transfers', `Upload failed: node ${anonRef(this.opts.logger, node.id)} (${code})`);
    this.opts.onToast('error', 'toast.uploadFailed');
  }

  private finishJob(job: UploadJob, status: TransferStatus, code: string | null = null): void {
    job.status = status;
    job.errorCode = code;
    job.speedBps = 0;
    job.updatedAt = Date.now();
    this.save();
    this.emit(true);
  }

  private emit(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastEmit < 250) return;
    this.lastEmit = now;
    this.opts.onProgress(this.records());
  }

  records(): TransferRecord[] {
    return this.jobs
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((job) => {
        const node = this.opts.index.get(job.nodeId);
        const elapsed = Math.max(0.5, (job.updatedAt - job.createdAt) / 1000);
        const speed = job.status === 'running' ? Math.round(job.transferred / elapsed) : 0;
        return {
          id: job.id,
          direction: 'upload',
          name: node?.name ?? '—',
          path: node ? this.opts.index.pathOf(node) : '—',
          size: job.size,
          transferred: Math.min(job.transferred, job.size),
          status: job.status,
          speedBps: speed,
          etaSec: speed > 0 ? Math.ceil((job.size - job.transferred) / speed) : null,
          chunksTotal: job.chunksTotal,
          chunksDone: job.chunksDone,
          errorCode: job.errorCode,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          retryCount: job.retryCount,
        };
      });
  }

  pause(id: string): void {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || (job.status !== 'running' && job.status !== 'queued')) return;
    job.paused = true;
    job.status = 'paused';
    job.speedBps = 0;
    this.save();
    this.emit(true);
  }

  resume(id: string): void {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (job.status === 'failed') {
      const node = this.opts.index.get(job.nodeId);
      if (!node?.stagingPath || !fs.existsSync(node.stagingPath)) return;
      job.status = 'queued';
      job.errorCode = null;
      job.retryCount = 0;
      job.canceled = false;
      job.paused = false;
      this.opts.index.updateFile(node.id, { status: 'pending', errorCode: null });
      this.opts.index.save();
      this.save();
      this.emit(true);
      void this.pump();
      return;
    }
    if (job.status !== 'paused') return;
    job.paused = false;
    job.status = 'queued';
    this.save();
    this.emit(true);
    void this.pump();
  }

  cancel(id: string): void {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || job.status === 'completed' || job.status === 'canceled') return;
    job.canceled = true;
    job.paused = false;
    const node = this.opts.index.get(job.nodeId);
    if (node && !node.deleted && node.id !== 'root') {
      // Snapshot before the tombstone wipes the node: staging + Telegram chunks
      // of the partial upload must disappear as well.
      const staging = node.stagingPath;
      const channelId = node.channelId;
      const messageIds = node.chunks.map((chunk) => chunk.messageId);
      this.opts.index.remove(node.id);
      if (staging) secureDeleteFile(staging);
      this.opts.cache?.deleteByMessageIds(messageIds);
      if (channelId && messageIds.length > 0) this.enqueueDeletion(channelId, messageIds);
      this.opts.index.save();
      this.opts.onStructureChanged();
    }
    this.finishJob(job, 'canceled');
  }

  /**
   * Permanently deletes one transfer: cancels a running/queued upload, removes
   * every history record linked to the node, then deletes the file through the
   * provider's single deletion pipeline (Telegram chunks, staging, cache and
   * index tombstone). Download records are simply removed from history.
   */
  async deleteTransfer(id: string): Promise<void> {
    const job = this.jobs.find((candidate) => candidate.id === id);
    if (!job) return;
    const nodeId = job.nodeId;
    job.canceled = true;
    job.paused = false;
    job.status = 'canceled';
    job.speedBps = 0;
    job.updatedAt = Date.now();
    // 1) history disappears immediately (UI + transfers.json).
    this.jobs = this.jobs.filter((candidate) => candidate.id !== id && !(nodeId && candidate.nodeId === nodeId));
    this.save();
    this.emit(true);
    // 2) the file itself (if any) goes through the full deletion path.
    if (nodeId) {
      const node = this.opts.index.get(nodeId);
      if (node && !node.deleted && node.id !== 'root') {
        const handled = this.opts.deleteNode ? await this.opts.deleteNode(nodeId) : false;
        if (!handled) this.deleteNodeFallback(nodeId);
      }
    }
  }

  /** Cancels and forgets every job linked to the given nodes (provider hook). */
  purgeNodes(nodeIds: string[]): void {
    if (nodeIds.length === 0) return;
    const set = new Set(nodeIds);
    let changed = false;
    for (const job of this.jobs) {
      if (!set.has(job.nodeId)) continue;
      job.canceled = true;
      job.paused = false;
      job.status = 'canceled';
      job.speedBps = 0;
      job.updatedAt = Date.now();
      changed = true;
    }
    if (!changed) return;
    this.jobs = this.jobs.filter((job) => !set.has(job.nodeId));
    this.save();
    this.emit(true);
  }

  /** Clears completed/canceled/failed transfer history, keeping active jobs and the deletion queue. */
  clearHistory(): void {
    this.jobs = this.jobs.filter((job) => job.status !== 'completed' && job.status !== 'canceled' && job.status !== 'failed');
    this.save();
    this.emit(true);
  }

  /**
   * Self-contained fallback used only when no provider is wired (unit tests):
   * tombstone the node, wipe its staging/cache and queue the Telegram deletion.
   */
  private deleteNodeFallback(nodeId: string): void {
    const node = this.opts.index.get(nodeId);
    if (!node || node.deleted) return;
    const staging: string[] = [];
    const messageIds: number[] = [];
    const byChannel = new Map<string, number[]>();
    const collect = (current: DriveNode): void => {
      if (current.stagingPath) staging.push(current.stagingPath);
      for (const chunk of current.chunks) {
        messageIds.push(chunk.messageId);
        if (!current.channelId) continue;
        const list = byChannel.get(current.channelId) ?? [];
        list.push(chunk.messageId);
        byChannel.set(current.channelId, list);
      }
      if (current.type === 'folder') for (const child of this.opts.index.children(current.id)) collect(child);
    };
    collect(node);
    this.opts.index.remove(node.id);
    for (const file of staging) secureDeleteFile(file);
    this.opts.cache?.deleteByMessageIds(messageIds);
    this.opts.index.save();
    for (const [channelId, ids] of byChannel) this.enqueueDeletion(channelId, ids);
    this.opts.onStructureChanged();
  }

  clearCompleted(): void {
    this.jobs = this.jobs.filter((job) => job.status !== 'completed' && job.status !== 'canceled' && job.status !== 'failed');
    this.save();
    this.emit(true);
  }

  enqueueDeletion(channelId: string, messageIds: number[]): void {
    if (messageIds.length === 0) return;
    // Avoid queueing the same Telegram message twice (e.g. a chunk uploaded by
    // an in-flight job right after the deletion snapshot was taken).
    const queued = new Set<number>();
    for (const job of this.deletions) {
      if (job.channelId !== channelId) continue;
      for (const id of job.messageIds) queued.add(id);
    }
    const unique = [...new Set(messageIds)].filter((id) => Number.isFinite(id) && !queued.has(id));
    if (unique.length === 0) return;
    this.deletions.push({
      id: crypto.randomUUID(),
      channelId,
      messageIds: unique,
      attempts: 0,
      lastError: null,
      nextAttemptAt: 0,
      createdAt: Date.now(),
    });
    this.save();
    if (this.started) void this.pump();
  }

  /** Deletes staging files for completed jobs after a grace period (crash safety). */
  cleanupStaging(): void {
    try {
      const dir = path.join(this.opts.dataDir, 'staging');
      if (!fs.existsSync(dir)) return;
      const cutoff = Date.now() - STAGING_GRACE_COMPLETED_MS;
      for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        const stat = fs.statSync(file);
        if (stat.mtimeMs < cutoff && !this.opts.index.allNodes().some((n) => n.stagingPath === file)) {
          secureDeleteFile(file);
        }
      }
    } catch {
      /* ignore */
    }
  }
}

export function errorCodeOf(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message || '';
    const known = /^E_[A-Z_]+$/.exec(message);
    if (known) return known[0];
    const code = (error as Error & { code?: string; errorMessage?: string }).code;
    if (code && /^E_[A-Z_]+$/.test(code)) return code;
    const em = (error as Error & { errorMessage?: string }).errorMessage;
    if (em?.includes('FLOOD')) return 'E_FLOOD_WAIT';
    if (em?.includes('API_ID')) return 'E_API_INVALID';
    if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ENOTFOUND') return 'E_NETWORK';
    return message.slice(0, 80) || 'E_UNKNOWN';
  }
  return 'E_UNKNOWN';
}

export function floodSecondsOf(error: unknown): number | null {
  const e = error as { seconds?: number; errorMessage?: string; message?: string };
  if (typeof e?.seconds === 'number' && e.seconds > 0) return e.seconds;
  const match = /FLOOD_WAIT_(\d+)/.exec(e?.errorMessage ?? e?.message ?? '');
  return match ? Number(match[1]) : null;
}
