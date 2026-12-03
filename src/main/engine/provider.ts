// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import type { IndexEntry, Settings } from '../../shared/types';
import type { DriveProvider, FsNode, ReadHandle, WriteHandle } from '../mount/provider';
import { ChunkCache, secureDeleteFile } from './cache';
import { sha256Buffer } from './chunker';
import { chunkAad, decryptPayload } from './crypto';
import type { ChunkRef, DriveNode, IndexStore } from './index-store';
import { DynamicSemaphore } from './limits';
import type { RemoteStore } from './remote';

export interface ProviderHooks {
  /** Persist the index and schedule a remote index push. */
  onMutation(): void;
  /** Queue a Telegram upload for a freshly finished file. */
  onUploadNeeded(nodeId: string): void;
  /** Queue deletion of Telegram messages that no longer belong to the index. */
  onDeleteNeeded(channelId: string, messageIds: number[]): void;
  /**
   * Called before a file/folder subtree is tombstoned: the transfer manager
   * cancels running jobs and drops every history record linked to the nodes.
   */
  onNodesRemoved?(nodeIds: string[]): void;
  /** Returns the AES key, or null when the vault is locked / encryption off. */
  encryptionKey(): Buffer | null;
  settings(): Settings;
}

export interface LocalProviderOptions {
  index: IndexStore;
  remote: RemoteStore;
  cache: ChunkCache;
  dataDir: string;
  logger: {
    info(scope: string, msg: string): void;
    warn(scope: string, msg: string): void;
    error(scope: string, msg: string, err?: unknown): void;
    /** Stable salted anonymous id; falls back to an unsalted hash in tests. */
    anon?(token: string): string;
  };
  hooks: ProviderHooks;
}

function err(code: string): Error {
  return new Error(code);
}

/** Anonymous node reference for logs: never a name, id or path. */
function anonRef(logger: { anon?(token: string): string }, id: string): string {
  if (logger.anon) return logger.anon(id);
  return `anon-${crypto.createHash('sha256').update(id).digest('hex').slice(0, 8)}`;
}

export function kindFromName(name: string): 'image' | 'video' | 'audio' | 'document' | 'archive' | 'other' | 'folder' {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'svg', 'tif', 'tiff'].includes(ext)) return 'image';
  if (['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'flac', 'ogg', 'm4a', 'opus', 'aac'].includes(ext)) return 'audio';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'].includes(ext)) return 'archive';
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'json', 'rtf', 'odt'].includes(ext)) return 'document';
  return 'other';
}

export class LocalDriveProvider implements DriveProvider {
  private readonly stagingDir: string;
  private readonly inflight = new Map<string, Promise<Buffer>>();
  private stagingWriteLock = new Map<string, Promise<void>>();
  /** Limits concurrent Telegram chunk downloads (Settings.downloadConcurrency). */
  private readonly downloadSlots: DynamicSemaphore;

  constructor(private readonly opts: LocalProviderOptions) {
    this.stagingDir = path.join(opts.dataDir, 'staging');
    this.downloadSlots = new DynamicSemaphore(() => opts.hooks.settings().downloadConcurrency);
    fs.mkdirSync(this.stagingDir, { recursive: true });
    // Recover orphaned .part files from a previous crash: they are referenced by
    // the index (status pending) and re-queued by the transfer manager.
    for (const name of fs.readdirSync(this.stagingDir)) {
      if (!name.endsWith('.part')) continue;
      const referenced = this.opts.index
        .allNodes()
        .some((node) => node.stagingPath && path.basename(node.stagingPath) === name);
      if (!referenced) {
        try {
          fs.unlinkSync(path.join(this.stagingDir, name));
        } catch {
          /* ignore */
        }
      }
    }
  }

  private toFsNode(node: DriveNode): FsNode {
    return {
      name: node.name,
      isDir: node.type === 'folder',
      size: node.type === 'folder' ? 0 : node.size,
      mtimeMs: node.mtime,
      ctimeMs: node.ctime,
      id: node.id,
    };
  }

  async stat(p: string): Promise<FsNode | null> {
    const node = this.opts.index.resolve(p);
    return node && node.id !== 'root' ? this.toFsNode(node) : node ? { ...this.toFsNode(node), name: '' } : null;
  }

  async list(p: string): Promise<FsNode[]> {
    const node = this.opts.index.resolve(p);
    if (!node) throw err('E_NOT_FOUND');
    if (node.type !== 'folder') throw err('E_NOT_A_DIRECTORY');
    return this.opts.index.children(node.id).map((child) => this.toFsNode(child));
  }

  async openRead(p: string): Promise<ReadHandle> {
    const node = this.opts.index.resolve(p);
    if (!node) throw err('E_NOT_FOUND');
    if (node.type !== 'file') throw err('E_IS_A_DIRECTORY');
    const size = node.size;
    return {
      size,
      read: async (offset: number, length: number) => this.readFileRange(node, offset, length),
      close: async () => undefined,
    };
  }

  private stagingIsReadable(node: DriveNode): boolean {
    return Boolean(node.stagingPath && node.status !== 'ready' && fs.existsSync(node.stagingPath));
  }

  private async readStaging(file: string, offset: number, length: number): Promise<Buffer> {
    const handle = await fs.promises.open(file, 'r');
    try {
      const stat = await handle.stat();
      const len = Math.max(0, Math.min(length, stat.size - offset));
      if (len === 0) return Buffer.alloc(0);
      const buffer = Buffer.allocUnsafe(len);
      let read = 0;
      while (read < len) {
        const result = await handle.read(buffer, read, len - read, offset + read);
        if (result.bytesRead === 0) break;
        read += result.bytesRead;
      }
      return read === len ? buffer : buffer.subarray(0, read);
    } finally {
      await handle.close();
    }
  }

  private async readFileRange(node: DriveNode, offset: number, length: number): Promise<Buffer> {
    const size = node.size;
    const start = Math.max(0, Math.min(offset, size));
    const end = Math.max(start, Math.min(size, offset + length));
    if (end <= start) return Buffer.alloc(0);
    if (this.stagingIsReadable(node)) {
      return this.readStaging(node.stagingPath as string, start, end - start);
    }
    if (node.status !== 'ready') throw err('E_NOT_READY');
    const chunks = [...node.chunks].sort((a, b) => a.index - b.index);
    if (chunks.length === 0) return Buffer.alloc(0);
    // Unencrypted chunks can be fetched as exact Telegram byte ranges: this is
    // what makes cold video seeking/streaming and thumbnails fast (no need to
    // download a whole 16 MiB part to read a few kilobytes). Encrypted chunks
    // must be fetched whole because AES-GCM authenticates the complete payload.
    if (!node.encrypted) {
      const channelId = node.channelId;
      if (!channelId) throw err('E_NODE_CHANNEL_MISSING');
      const parts: Buffer[] = [];
      let chunkStart = 0;
      for (const ref of chunks) {
        const plainSize = ref.plainSize ?? ref.size;
        const chunkEnd = chunkStart + plainSize;
        if (chunkEnd <= start) {
          chunkStart = chunkEnd;
          continue;
        }
        if (chunkStart >= end) break;
        const from = Math.max(0, start - chunkStart);
        const to = Math.min(plainSize, end - chunkStart);
        if (to > from) {
          const data = await this.opts.remote.downloadRange(
            { channelId, messageId: ref.messageId, size: ref.size },
            from,
            to - from,
          );
          if (data.length === 0) break;
          parts.push(data);
        }
        chunkStart = chunkEnd;
        if (chunkStart >= end) break;
      }
      return Buffer.concat(parts);
    }
    const parts: Buffer[] = [];
    let cursor = start;
    let chunkStart = 0;
    for (const ref of chunks) {
      const plainSize = ref.plainSize ?? ref.size;
      const chunkEnd = chunkStart + plainSize;
      if (chunkEnd <= start) {
        chunkStart = chunkEnd;
        continue;
      }
      if (chunkStart >= end) break;
      const data = await this.loadChunk(node, ref);
      const from = Math.max(0, start - chunkStart);
      const to = Math.min(data.length, end - chunkStart);
      if (to > from) parts.push(data.subarray(from, to));
      cursor = chunkEnd;
      chunkStart = chunkEnd;
      if (cursor >= end) break;
    }
    return Buffer.concat(parts);
  }

  private async loadChunk(node: DriveNode, ref: ChunkRef): Promise<Buffer> {
    const cacheKey = `${ref.messageId}:${ref.index}`;
    const cached = this.opts.cache.get(cacheKey);
    if (cached) return cached;
    const existing = this.inflight.get(cacheKey);
    if (existing) return existing;
    const task = (async () => {
      const channelId = node.channelId;
      if (!channelId) throw err('E_NODE_CHANNEL_MISSING');
      const remoteChunk = { channelId, messageId: ref.messageId, size: ref.size };
      const release = await this.downloadSlots.acquire();
      let plain: Buffer;
      try {
        if (ref.encrypted) {
          const key = this.opts.hooks.encryptionKey();
          if (!key) throw err('E_VAULT_LOCKED');
          const payload = await this.opts.remote.downloadAll(remoteChunk);
          plain = decryptPayload(payload, key, chunkAad(node.id, ref.index));
        } else {
          plain = await this.opts.remote.downloadRange(remoteChunk, 0, ref.size);
        }
      } finally {
        release();
      }
      if (ref.sha256 && sha256Buffer(plain) !== ref.sha256) throw err('E_CHUNK_CHECKSUM');
      if (ref.plainSize !== undefined && plain.length !== ref.plainSize) throw err('E_CHUNK_SIZE');
      this.opts.cache.put(cacheKey, plain);
      return plain;
    })();
    this.inflight.set(cacheKey, task);
    try {
      return await task;
    } catch (error) {
      this.opts.logger.warn(
        'drive',
        `Chunk read failed (node ${anonRef(this.opts.logger, node.id)} part ${ref.index}): ${(error as Error).message}`,
      );
      throw error;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  async beginWrite(p: string, expectedSize: number): Promise<WriteHandle> {
    const normalized = this.opts.index.normalizePath(p);
    const parentPath = normalized.slice(0, normalized.lastIndexOf('/')) || '/';
    const name = normalized.slice(normalized.lastIndexOf('/') + 1);
    if (!name) throw err('E_INVALID_PATH');
    const parent = this.opts.index.resolve(parentPath);
    if (!parent) throw err('E_NOT_FOUND');
    if (parent.type !== 'folder') throw err('E_NOT_A_DIRECTORY');
    const stagingPath = path.join(this.stagingDir, `${randomId()}.part`);
    const handle = await fs.promises.open(stagingPath, 'w+');
    let highWater = 0;
    let closed = false;
    let finished = false;
    const queue = this.stagingWriteLock;
    const chainKey = `${parent.id}/${name.toLowerCase()}`;
    const writeAt = async (offset: number, data: Buffer) => {
      if (closed) throw err('E_WRITE_CLOSED');
      let pos = offset;
      let done = 0;
      while (done < data.length) {
        const result = await handle.write(data, done, data.length - done, pos);
        done += result.bytesWritten;
        pos += result.bytesWritten;
      }
      highWater = Math.max(highWater, offset + data.length);
    };
    const self: WriteHandle = {
      write: async (offset, data) => {
        const previous = queue.get(chainKey) ?? Promise.resolve();
        const next = previous.then(() => writeAt(offset, data));
        queue.set(chainKey, next.catch(() => undefined));
        await next;
      },
      finish: async () => {
        if (finished) return;
        finished = true;
        const previous = queue.get(chainKey) ?? Promise.resolve();
        await previous.catch(() => undefined);
        await handle.sync();
        await handle.close();
        closed = true;
        const size = expectedSize >= 0 ? expectedSize : highWater;
        const encrypted = Boolean(this.opts.hooks.settings().encryptionEnabled);
        if (encrypted && !this.opts.hooks.encryptionKey()) {
          secureDeleteFile(stagingPath);
          throw err('E_VAULT_LOCKED');
        }
        // Overwriting an existing file must not leave the previous Telegram
        // chunks behind: snapshot them before upsertFile resets the node.
        const replaced = this.opts.index.childByName(parent.id, name);
        const replacedChunks = replaced?.type === 'file' ? replaced.chunks.slice() : [];
        const replacedChannel = replaced?.channelId ?? null;
        const replacedStaging = replaced?.stagingPath ?? null;
        const node = this.opts.index.upsertFile(parent.id, name, size, stagingPath, encrypted);
        this.opts.index.save();
        if (replacedStaging && replacedStaging !== stagingPath) secureDeleteFile(replacedStaging);
        if (replacedChunks.length > 0) {
          this.opts.cache.deleteByMessageIds(replacedChunks.map((chunk) => chunk.messageId));
          if (replacedChannel) this.opts.hooks.onDeleteNeeded(replacedChannel, replacedChunks.map((chunk) => chunk.messageId));
        }
        this.opts.hooks.onMutation();
        this.opts.hooks.onUploadNeeded(node.id);
        this.opts.logger.info('drive', `Write finished: node ${anonRef(this.opts.logger, node.id)} (${size} bytes)`);
      },
      abort: async () => {
        if (closed) return;
        closed = true;
        try {
          await handle.close();
        } catch {
          /* ignore */
        }
        secureDeleteFile(stagingPath);
      },
    };
    return self;
  }

  async mkdir(p: string): Promise<void> {
    const normalized = this.opts.index.normalizePath(p);
    if (normalized === '/') throw err('E_EXISTS');
    const parentPath = normalized.slice(0, normalized.lastIndexOf('/')) || '/';
    const name = normalized.slice(normalized.lastIndexOf('/') + 1);
    const parent = this.opts.index.resolve(parentPath);
    if (!parent) throw err('E_NOT_FOUND');
    if (parent.type !== 'folder') throw err('E_NOT_A_DIRECTORY');
    if (this.opts.index.childByName(parent.id, name)) throw err('E_EXISTS');
    this.opts.index.createFolder(parent.id, name);
    this.opts.index.save();
    this.opts.hooks.onMutation();
  }

  async remove(p: string): Promise<void> {
    const node = this.opts.index.resolve(p);
    if (!node || node.id === 'root') throw err('E_NOT_FOUND');
    // DELETE from Explorer/rclone always lands here (via the WebDAV layer). It
    // uses exactly the same complete deletion path as the UI action below.
    this.deleteSubtree(node, false);
  }

  async removeTree(p: string): Promise<void> {
    const node = this.opts.index.resolve(p);
    if (!node || node.id === 'root') throw err('E_NOT_FOUND');
    this.deleteSubtree(node, true);
  }

  /**
   * Single deletion entry point shared by the Windows/WebDAV DELETE and the UI
   * remove action. Returns how many paths were effectively removed.
   * Paths that no longer resolve (deleted in the meantime, overlap of a manual
   * multi-selection) are skipped.
   */
  removePaths(paths: string[]): number {
    let removed = 0;
    for (const raw of paths) {
      let node: DriveNode | null;
      try {
        node = this.opts.index.resolve(raw);
      } catch {
        node = null;
      }
      if (!node || node.id === 'root') continue;
      this.deleteSubtree(node, true);
      removed += 1;
    }
    return removed;
  }

  /** Deletes a node by internal id (used by `transfers.delete`). */
  removeNodeById(nodeId: string): boolean {
    const node = this.opts.index.get(nodeId);
    if (!node || node.id === 'root' || node.deleted) return false;
    this.deleteSubtree(node, true);
    return true;
  }

  /**
   * The one and only permanent-deletion pipeline:
   *  1. snapshot sensitive data (staging paths, chunk message ids per channel);
   *  2. tell the transfer manager to cancel running jobs and drop history rows;
   *  3. tombstone the subtree in the index (anonymous tombstone, see IndexStore);
   *  4. best-effort overwrite + delete staging files and purge the chunk cache;
   *  5. persist, refresh the UI, and append a persistent remote-deletion job for
   *     every Telegram message (retried forever by TransferManager).
   */
  private deleteSubtree(root: DriveNode, recursive: boolean): number {
    if (root.type === 'folder' && !recursive && this.opts.index.children(root.id).length > 0) throw err('E_NOT_EMPTY');
    const nodeIds: string[] = [];
    const stagingPaths: string[] = [];
    const messageIds = new Set<number>();
    const byChannel = new Map<string, number[]>();
    const collect = (node: DriveNode): void => {
      nodeIds.push(node.id);
      if (node.stagingPath) stagingPaths.push(node.stagingPath);
      if (node.type === 'folder') {
        for (const child of this.opts.index.children(node.id)) collect(child);
      }
      for (const chunk of node.chunks) {
        messageIds.add(chunk.messageId);
        // Fall back to the drive channel: a node that never completed an upload
        // may still carry partial chunks without a per-node channel id.
        const channelId = node.channelId ?? this.opts.index.driveChannelId;
        if (!channelId) continue;
        const list = byChannel.get(channelId) ?? [];
        list.push(chunk.messageId);
        byChannel.set(channelId, list);
      }
    };
    collect(root);
    // 2) Stop uploads/history before the node disappears, so an in-flight chunk
    // cannot be written into a node that no longer exists.
    this.opts.hooks.onNodesRemoved?.(nodeIds);
    // 3) Tombstone the whole subtree.
    this.opts.index.remove(root.id);
    // 4) Local traces: staging bytes overwritten then unlinked, chunk cache purged.
    for (const staging of stagingPaths) secureDeleteFile(staging);
    this.opts.cache.deleteByMessageIds(messageIds);
    // 5) Persist + schedule the removable Telegram messages.
    this.opts.index.save();
    this.opts.hooks.onMutation();
    for (const [channelId, ids] of byChannel) this.opts.hooks.onDeleteNeeded(channelId, ids);
    this.opts.logger.info(
      'drive',
      `Permanent delete: ${nodeIds.length} node(s), ${messageIds.size} Telegram message(s) queued` +
        `${nodeIds[0] ? `, first node ${anonRef(this.opts.logger, nodeIds[0])}` : ''}`,
    );
    return nodeIds.length;
  }

  async move(from: string, to: string): Promise<void> {
    const node = this.opts.index.resolve(from);
    if (!node || node.id === 'root') throw err('E_NOT_FOUND');
    const target = this.opts.index.normalizePath(to);
    const parentPath = target.slice(0, target.lastIndexOf('/')) || '/';
    const name = target.slice(target.lastIndexOf('/') + 1);
    const parent = this.opts.index.resolve(parentPath);
    if (!parent || parent.type !== 'folder') throw err('E_NOT_FOUND');
    if (!name) throw err('E_INVALID_PATH');
    const existing = this.opts.index.childByName(parent.id, name);
    if (existing && existing.id !== node.id) throw err('E_EXISTS');
    if (parent.id !== node.parentId) this.opts.index.move(node.id, parent.id);
    this.opts.index.rename(node.id, name);
    this.opts.index.save();
    this.opts.hooks.onMutation();
    this.opts.logger.info(
      'drive',
      `Moved: node ${anonRef(this.opts.logger, node.id)} -> parent node ${anonRef(this.opts.logger, parent.id)}`,
    );
  }

  async copy(from: string, to: string): Promise<void> {
    const node = this.opts.index.resolve(from);
    if (!node || node.id === 'root') throw err('E_NOT_FOUND');
    const target = this.opts.index.normalizePath(to);
    const parentPath = target.slice(0, target.lastIndexOf('/')) || '/';
    const name = target.slice(target.lastIndexOf('/') + 1);
    const parent = this.opts.index.resolve(parentPath);
    if (!parent || parent.type !== 'folder') throw err('E_NOT_FOUND');
    const replaced = this.opts.index.childByName(parent.id, name);
    if (replaced) this.deleteSubtree(replaced, true);
    if (node.type === 'folder') {
      const folder = this.opts.index.createFolder(parent.id, name);
      for (const child of this.opts.index.children(node.id)) {
        await this.copy(`${this.opts.index.pathOf(node)}/${child.name}`, `${this.opts.index.pathOf(folder)}/${child.name}`);
      }
    } else {
      const handle = await this.openRead(this.opts.index.pathOf(node));
      const writer = await this.beginWrite(`${this.opts.index.pathOf(parent)}/${name}`, handle.size);
      try {
        const blockSize = 4 * 1024 * 1024;
        for (let offset = 0; offset < handle.size; offset += blockSize) {
          const block = await handle.read(offset, blockSize);
          await writer.write(offset, block);
        }
        await writer.finish();
      } finally {
        await handle.close();
      }
    }
    this.opts.index.save();
    this.opts.hooks.onMutation();
  }

  /** Entry list used by the UI (not the filesystem): enriched nodes. */
  listEntries(p: string): IndexEntry[] {
    const node = this.opts.index.resolve(p);
    if (!node || node.type !== 'folder') return [];
    return this.opts.index.children(node.id).map((child) => ({
      id: child.id,
      parentId: child.parentId,
      name: child.name,
      type: child.type,
      size: child.size,
      mtime: child.mtime,
      sha256: child.sha256,
      encrypted: child.encrypted,
      status: child.status,
      chunks: child.chunks.length,
      kind: child.type === 'folder' ? 'folder' : kindFromName(child.name),
    })) as IndexEntry[];
  }

  entryAt(p: string): IndexEntry | null {
    const node = this.opts.index.resolve(p);
    if (!node || node.id === 'root') return null;
    return {
      id: node.id,
      parentId: node.parentId,
      name: node.name,
      type: node.type,
      size: node.size,
      mtime: node.mtime,
      sha256: node.sha256,
      encrypted: node.encrypted,
      status: node.status,
      chunks: node.chunks.length,
      kind: node.type === 'folder' ? 'folder' : kindFromName(node.name),
    } as IndexEntry;
  }

  pathOf(nodeId: string): string | null {
    const node = this.opts.index.get(nodeId);
    return node ? this.opts.index.pathOf(node) : null;
  }

  statistics() {
    return this.opts.index.stats();
  }

  /** Re-evaluates the download concurrency limit after a settings change. */
  refreshLimits(): void {
    this.downloadSlots.refresh();
  }

  /** Used by the drive self-test / UI to know whether a node is still uploading. */
  pendingNodeIds(): string[] {
    return this.opts.index.pendingUploads().map((node) => node.id);
  }
}

function randomId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function createHttpServerProbe(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = http.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}
