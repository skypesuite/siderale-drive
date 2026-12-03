// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeName, uniqueName } from './chunker';

export interface ChunkRef {
  index: number;
  messageId: number;
  /** Size of the stored payload as uploaded (includes encryption overhead when enabled). */
  size: number;
  /** Size of the plaintext chunk (equals size when not encrypted). */
  plainSize?: number;
  sha256: string | null;
  encrypted: boolean;
}

export type NodeStatus = 'ready' | 'uploading' | 'pending' | 'error';

export interface DriveNode {
  id: string;
  parentId: string | null;
  name: string;
  type: 'file' | 'folder';
  size: number;
  mtime: number;
  ctime: number;
  sha256: string | null;
  encrypted: boolean;
  status: NodeStatus;
  chunks: ChunkRef[];
  channelId: string | null;
  version: number;
  deleted: boolean;
  stagingPath?: string | null;
  errorCode?: string | null;
}

export interface IndexMeta {
  schema: 2;
  deviceId: string;
  lamport: number;
  generation: number;
  driveChannelId: string | null;
  /** Access hash of the drive channel: survives logout/login and avoids losing the channel when dialogs are stale. */
  driveChannelAccessHash: string | null;
  updatedAt: number;
}

export interface SerializedIndex {
  schema: 2;
  meta: IndexMeta;
  nodes: DriveNode[];
}

/**
 * Tombstones (deleted nodes) are swept after 7 days. Rationale: the tombstone is
 * needed long enough for every device to receive it through the remote index;
 * after that, keeping it only preserves linkability metadata. The remote index
 * push and the periodic pull make 7 days a safe, simple window (a very long
 * offline device may resurrect an entry deleted elsewhere more than 7 days
 * ago — accepted trade-off, see the 1.1.0 report).
 */
export const TOMBSTONE_TTL_MS = 7 * 24 * 3600 * 1000;
const ROOT_ID = 'root';

/**
 * Converts a node into the exact serialized form used on disk and on Telegram.
 * Live nodes keep their metadata; tombstones are reduced to the strict minimum
 * needed for sync (id, parent, deleted flag, lamport version, mtime) so no file
 * name, size, hash, chunk list, channel id or path is ever written or sent.
 */
function serializeNode(node: DriveNode): DriveNode {
  if (!node.deleted) return { ...node };
  return {
    id: node.id,
    parentId: node.parentId,
    deleted: true,
    version: node.version,
    mtime: node.mtime,
  } as unknown as DriveNode;
}

function isChunkRef(value: unknown): value is ChunkRef {
  if (!value || typeof value !== 'object') return false;
  const ref = value as Partial<ChunkRef>;
  return typeof ref.index === 'number' && typeof ref.messageId === 'number' && typeof ref.size === 'number';
}

/**
 * Rebuilds a full in-memory node from serialized data (which, for tombstones,
 * only carries the anonymous fields). Sensitive fields of old 1.0.x tombstones
 * are discarded here: this is the one-time privacy migration.
 */
function hydrateNode(raw: Partial<DriveNode> | null | undefined, fallbackMtime = Date.now()): DriveNode | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id.length === 0) return null;
  const deleted = raw.deleted === true;
  const mtime = typeof raw.mtime === 'number' && Number.isFinite(raw.mtime) ? raw.mtime : fallbackMtime;
  if (deleted) {
    return {
      id: raw.id,
      parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
      name: '',
      type: 'file',
      size: 0,
      mtime,
      ctime: mtime,
      sha256: null,
      encrypted: false,
      status: 'ready',
      chunks: [],
      channelId: null,
      version: typeof raw.version === 'number' && Number.isFinite(raw.version) ? raw.version : 0,
      deleted: true,
      stagingPath: null,
      errorCode: null,
    };
  }
  return {
    id: raw.id,
    parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
    name: typeof raw.name === 'string' ? raw.name : '',
    type: raw.type === 'folder' ? 'folder' : 'file',
    size: typeof raw.size === 'number' && Number.isFinite(raw.size) ? raw.size : 0,
    mtime,
    ctime: typeof raw.ctime === 'number' && Number.isFinite(raw.ctime) ? raw.ctime : mtime,
    sha256: typeof raw.sha256 === 'string' ? raw.sha256 : null,
    encrypted: raw.encrypted === true,
    status: raw.status === 'uploading' || raw.status === 'pending' || raw.status === 'error' ? raw.status : 'ready',
    chunks: Array.isArray(raw.chunks) ? raw.chunks.filter(isChunkRef) : [],
    channelId: typeof raw.channelId === 'string' ? raw.channelId : null,
    version: typeof raw.version === 'number' && Number.isFinite(raw.version) ? raw.version : 0,
    deleted: false,
    stagingPath: typeof raw.stagingPath === 'string' ? raw.stagingPath : null,
    errorCode: typeof raw.errorCode === 'string' ? raw.errorCode : null,
  };
}

/** Strips every sensitive field from a node that is being tombstoned. */
function anonymizeTombstone(node: DriveNode): void {
  node.deleted = true;
  node.status = 'ready';
  node.name = '';
  node.size = 0;
  node.sha256 = null;
  node.chunks = [];
  node.channelId = null;
  node.encrypted = false;
  node.stagingPath = null;
  node.errorCode = null;
}

/** True when a serialized tombstone still carries fields the 1.1.0 privacy rule forbids. */
function tombstoneHasSensitiveFields(raw: Partial<DriveNode>): boolean {
  return (
    raw.name !== undefined ||
    raw.size !== undefined ||
    raw.sha256 !== undefined ||
    raw.chunks !== undefined ||
    raw.channelId !== undefined ||
    raw.stagingPath !== undefined ||
    raw.errorCode !== undefined ||
    raw.encrypted !== undefined
  );
}

export class IndexStore {
  private readonly dir: string;
  private readonly file: string;
  private nodes = new Map<string, DriveNode>();
  private meta: IndexMeta;
  private dirty = false;

  constructor(dataDir: string, existingDeviceId?: string) {
    this.dir = path.join(dataDir, 'index');
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'index.json');
    this.meta = {
      schema: 2,
      deviceId: existingDeviceId ?? crypto.randomUUID(),
      lamport: 1,
      generation: 0,
      driveChannelId: null,
      driveChannelAccessHash: null,
      updatedAt: Date.now(),
    };
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as SerializedIndex;
      if (parsed.schema !== 2) return;
      this.meta = { ...this.meta, ...parsed.meta, deviceId: this.meta.deviceId };
      let migrated = false;
      for (const raw of Array.isArray(parsed.nodes) ? parsed.nodes : []) {
        const node = hydrateNode(raw);
        if (!node) continue;
        if (node.deleted && tombstoneHasSensitiveFields(raw)) migrated = true;
        this.nodes.set(node.id, node);
      }
      const purged = this.purgeTombstones();
      // One-time privacy migration: rewrite the index immediately so old
      // tombstones lose their name/size/hash/chunks/path fields on disk too.
      if (migrated || purged > 0) this.save();
    } catch {
      /* corrupted index: keep what we can, a remote index can restore it */
    }
  }

  save(): void {
    this.purgeTombstones();
    const tmp = `${this.file}.tmp`;
    const payload: SerializedIndex = {
      schema: 2,
      meta: this.meta,
      nodes: [...this.nodes.values()].map(serializeNode),
    };
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmp, this.file);
    this.dirty = false;
  }

  saveIfDirty(): void {
    if (this.dirty) this.save();
  }

  get deviceId(): string {
    return this.meta.deviceId;
  }

  get generation(): number {
    return this.meta.generation;
  }

  get driveChannelId(): string | null {
    return this.meta.driveChannelId;
  }

  get driveChannelAccessHash(): string | null {
    return this.meta.driveChannelAccessHash ?? null;
  }

  setDriveChannelAccessHash(accessHash: string | null): void {
    if (this.meta.driveChannelAccessHash === accessHash) return;
    this.meta.driveChannelAccessHash = accessHash;
    this.touch();
  }

  setDriveChannelId(channelId: string): void {
    if (this.meta.driveChannelId === channelId) return;
    this.meta.driveChannelId = channelId;
    this.touch();
  }

  setGeneration(generation: number): void {
    this.meta.generation = Math.max(this.meta.generation, generation);
    this.touch();
  }

  private touch(): void {
    this.meta.updatedAt = Date.now();
    this.meta.lamport += 1;
    this.dirty = true;
  }

  /** Drops tombstones older than 7 days (see TOMBSTONE_TTL_MS). Returns how many were removed. */
  purgeTombstones(now = Date.now()): number {
    const cutoff = now - TOMBSTONE_TTL_MS;
    let removed = 0;
    for (const [id, node] of this.nodes) {
      if (node.deleted && node.mtime < cutoff) {
        this.nodes.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this.dirty = true;
    return removed;
  }

  root(): DriveNode {
    return {
      id: ROOT_ID,
      parentId: null,
      name: '',
      type: 'folder',
      size: 0,
      mtime: Date.now(),
      ctime: Date.now(),
      sha256: null,
      encrypted: false,
      status: 'ready',
      chunks: [],
      channelId: null,
      version: 0,
      deleted: false,
    };
  }

  get(id: string): DriveNode | null {
    if (id === ROOT_ID) return this.root();
    return this.nodes.get(id) ?? null;
  }

  require(id: string): DriveNode {
    const node = this.get(id);
    if (!node) throw new Error('E_NOT_FOUND');
    return node;
  }

  normalizePath(input: string): string {
    let p = (input || '/').replace(/\\/g, '/');
    if (!p.startsWith('/')) p = `/${p}`;
    const parts = p.split('/').filter((part) => part.length > 0 && part !== '.');
    if (parts.some((part) => part === '..')) throw new Error('E_INVALID_PATH');
    return `/${parts.join('/')}`;
  }

  /** Resolves a virtual path to a node, or null. */
  resolve(input: string): DriveNode | null {
    const normalized = this.normalizePath(input);
    if (normalized === '/') return this.root();
    let current: DriveNode | null = this.root();
    for (const part of normalized.split('/').filter(Boolean)) {
      if (!current || current.type !== 'folder') return null;
      current = this.childByName(current.id, part);
      if (!current) return null;
    }
    return current;
  }

  childByName(parentId: string, name: string): DriveNode | null {
    const lower = name.toLowerCase();
    for (const node of this.nodes.values()) {
      if (!node.deleted && node.parentId === parentId && node.name.toLowerCase() === lower) return node;
    }
    return null;
  }

  children(parentId: string): DriveNode[] {
    return [...this.nodes.values()]
      .filter((node) => !node.deleted && node.parentId === parentId)
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
      });
  }

  pathOf(node: DriveNode): string {
    if (node.id === ROOT_ID) return '/';
    const parts: string[] = [];
    let current: DriveNode | null = node;
    let guard = 0;
    while (current && current.id !== ROOT_ID && guard++ < 512) {
      parts.unshift(current.name);
      current = current.parentId ? this.get(current.parentId) : null;
    }
    return `/${parts.join('/')}`;
  }

  parentOf(node: DriveNode): DriveNode {
    return node.parentId ? this.require(node.parentId) : this.root();
  }

  nameSet(parentId: string, excludeId?: string): Set<string> {
    const set = new Set<string>();
    for (const node of this.nodes.values()) {
      if (node.deleted || node.parentId !== parentId) continue;
      if (excludeId && node.id === excludeId) continue;
      set.add(node.name.toLowerCase());
    }
    return set;
  }

  private applyVersion(node: DriveNode): void {
    this.touch();
    node.version = this.meta.lamport;
  }

  createFolder(parentId: string, rawName: string): DriveNode {
    const parent = this.require(parentId);
    if (parent.type !== 'folder') throw new Error('E_NOT_A_DIRECTORY');
    const name = sanitizeName(rawName);
    const existing = this.childByName(parentId, name);
    if (existing) {
      if (existing.type === 'folder') return existing;
      throw new Error('E_EXISTS');
    }
    const now = Date.now();
    const node: DriveNode = {
      id: crypto.randomUUID(),
      parentId,
      name,
      type: 'folder',
      size: 0,
      mtime: now,
      ctime: now,
      sha256: null,
      encrypted: false,
      status: 'ready',
      chunks: [],
      channelId: null,
      version: 0,
      deleted: false,
    };
    this.applyVersion(node);
    this.nodes.set(node.id, node);
    return node;
  }

  ensureFolderPath(input: string): DriveNode {
    const normalized = this.normalizePath(input);
    if (normalized === '/') return this.root();
    let parent = this.root();
    for (const part of normalized.split('/').filter(Boolean)) {
      const existing = this.childByName(parent.id, part);
      if (existing && existing.type === 'folder') {
        parent = existing;
        continue;
      }
      if (existing && existing.type === 'file') throw new Error('E_EXISTS');
      parent = this.createFolder(parent.id, part);
    }
    return parent;
  }

  /** Creates or replaces a file node for a write session. */
  upsertFile(parentId: string, rawName: string, size: number, stagingPath: string, encrypted: boolean): DriveNode {
    const parent = this.require(parentId);
    if (parent.type !== 'folder') throw new Error('E_NOT_A_DIRECTORY');
    const name = sanitizeName(rawName);
    const existing = this.childByName(parentId, name);
    const now = Date.now();
    if (existing && existing.type === 'file') {
      existing.size = size;
      existing.stagingPath = stagingPath;
      existing.status = 'pending';
      existing.encrypted = encrypted;
      existing.sha256 = null;
      existing.chunks = [];
      existing.mtime = now;
      existing.errorCode = null;
      this.applyVersion(existing);
      return existing;
    }
    if (existing) throw new Error('E_EXISTS');
    const node: DriveNode = {
      id: crypto.randomUUID(),
      parentId,
      name,
      type: 'file',
      size,
      mtime: now,
      ctime: now,
      sha256: null,
      encrypted,
      status: 'pending',
      chunks: [],
      channelId: null,
      version: 0,
      deleted: false,
      stagingPath,
    };
    this.applyVersion(node);
    this.nodes.set(node.id, node);
    return node;
  }

  updateFile(
    id: string,
    patch: Partial<Pick<DriveNode, 'size' | 'stagingPath' | 'status' | 'sha256' | 'chunks' | 'channelId' | 'encrypted' | 'errorCode' | 'mtime'>>,
  ): DriveNode {
    const node = this.require(id);
    Object.assign(node, patch);
    this.applyVersion(node);
    return node;
  }

  touchFolder(id: string): void {
    const node = this.require(id);
    node.mtime = Date.now();
    this.applyVersion(node);
  }

  rename(id: string, rawName: string): DriveNode {
    const node = this.require(id);
    if (node.id === ROOT_ID) throw new Error('E_INVALID_PATH');
    const name = sanitizeName(rawName);
    if (name === node.name) return node;
    const parentId = node.parentId ?? ROOT_ID;
    const existing = this.childByName(parentId, name);
    if (existing && existing.id !== node.id) throw new Error('E_EXISTS');
    node.name = name;
    node.mtime = Date.now();
    this.applyVersion(node);
    return node;
  }

  move(id: string, newParentId: string): DriveNode {
    const node = this.require(id);
    if (node.id === ROOT_ID) throw new Error('E_INVALID_PATH');
    const parent = this.require(newParentId);
    if (parent.type !== 'folder') throw new Error('E_NOT_A_DIRECTORY');
    if (newParentId === node.id) throw new Error('E_INVALID_PATH');
    // Prevent moving a folder inside itself.
    let cursor: DriveNode | null = parent;
    let guard = 0;
    while (cursor && cursor.id !== ROOT_ID && guard++ < 512) {
      if (cursor.id === node.id) throw new Error('E_INVALID_PATH');
      cursor = cursor.parentId ? this.get(cursor.parentId) : null;
    }
    const existing = this.childByName(newParentId, node.name);
    if (existing && existing.id !== node.id) throw new Error('E_EXISTS');
    node.parentId = newParentId;
    node.mtime = Date.now();
    this.applyVersion(node);
    return node;
  }

  /** Marks a node (and its subtree) as deleted; returns all affected ids. */
  remove(id: string): string[] {
    const node = this.require(id);
    if (node.id === ROOT_ID) throw new Error('E_INVALID_PATH');
    const ids: string[] = [];
    const walk = (current: DriveNode) => {
      current.deleted = true;
      current.mtime = Date.now();
      current.status = 'ready';
      this.applyVersion(current);
      ids.push(current.id);
      if (current.type === 'folder') {
        for (const child of [...this.nodes.values()]) {
          if (child.parentId === current.id && !child.deleted) walk(child);
        }
      }
    };
    walk(node);
    // 1.1.0 privacy: a tombstone must be anonymous. Everything that is not
    // needed by the index sync is dropped right away, so the data never reaches
    // index.json nor the remote Telegram index.
    for (const affectedId of ids) {
      const tombstone = this.nodes.get(affectedId);
      if (tombstone) anonymizeTombstone(tombstone);
    }
    return ids;
  }

  /** Adds a tombstone for a node id that is already known to the caller (transfer cleanup). */
  anonymize(id: string): void {
    const node = this.nodes.get(id);
    if (!node) return;
    anonymizeTombstone(node);
  }

  allNodes(): DriveNode[] {
    return [...this.nodes.values()];
  }

  stats(): { usedBytes: number; fileCount: number; folderCount: number } {
    let usedBytes = 0;
    let fileCount = 0;
    let folderCount = 0;
    for (const node of this.nodes.values()) {
      if (node.deleted) continue;
      if (node.type === 'file') {
        usedBytes += node.size;
        fileCount += 1;
      } else {
        folderCount += 1;
      }
    }
    return { usedBytes, fileCount, folderCount };
  }

  toRemote(): SerializedIndex {
    return {
      schema: 2,
      meta: { ...this.meta },
      // Tombstones are serialized anonymously (see serializeNode).
      nodes: [...this.nodes.values()].map(serializeNode),
    };
  }

  /**
   * Merges a remote index without ever discarding local work: newer versions
   * win by id, and duplicate names in the same folder are kept by renaming the
   * losing copy instead of deleting it.
   */
  mergeRemote(remote: SerializedIndex): { added: number; updated: number; conflicts: number } {
    if (!remote || remote.schema !== 2 || !Array.isArray(remote.nodes)) return { added: 0, updated: 0, conflicts: 0 };
    this.meta.lamport = Math.max(this.meta.lamport, remote.meta?.lamport ?? 1);
    this.meta.driveChannelId = this.meta.driveChannelId ?? remote.meta?.driveChannelId ?? null;
    this.meta.driveChannelAccessHash = this.meta.driveChannelAccessHash ?? remote.meta?.driveChannelAccessHash ?? null;
    let added = 0;
    let updated = 0;
    for (const incomingRaw of remote.nodes) {
      const incoming = hydrateNode(incomingRaw, remote.meta?.updatedAt);
      if (!incoming) continue;
      const local = this.nodes.get(incoming.id);
      if (!local) {
        this.nodes.set(incoming.id, incoming);
        added += 1;
        continue;
      }
      const incomingWins =
        incoming.version > local.version ||
        (incoming.version === local.version && incoming.mtime > local.mtime) ||
        (incoming.version === local.version && incoming.mtime === local.mtime && (incoming.deleted ? false : local.deleted));
      if (incomingWins) {
        this.nodes.set(incoming.id, incoming);
        updated += 1;
      }
    }
    const conflicts = this.resolveNameConflicts();
    if (added || updated || conflicts) this.dirty = true;
    return { added, updated, conflicts };
  }

  private resolveNameConflicts(): number {
    let conflicts = 0;
    const byParent = new Map<string, DriveNode[]>();
    for (const node of this.nodes.values()) {
      if (node.deleted || !node.parentId) continue;
      const key = `${node.parentId}\u0000${node.name.toLowerCase()}`;
      const list = byParent.get(key) ?? [];
      list.push(node);
      byParent.set(key, list);
    }
    for (const list of byParent.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => b.version - a.version);
      const winner = list[0]!;
      for (const loser of list.slice(1)) {
        const stamp = new Date(loser.mtime).toISOString().slice(0, 10);
        const suffix = `(conflitto ${stamp})`;
        const dot = winner.name.lastIndexOf('.');
        const base = dot > 0 ? winner.name.slice(0, dot) : winner.name;
        const ext = dot > 0 ? winner.name.slice(dot) : '';
        const set = this.nameSet(loser.parentId!, loser.id);
        loser.name = uniqueName(`${base} ${suffix}${ext}`, set);
        this.applyVersion(loser);
        conflicts += 1;
      }
    }
    return conflicts;
  }

  encodeRemote(): Buffer {
    return Buffer.from(JSON.stringify(this.toRemote()), 'utf8');
  }

  static decodeRemote(data: Buffer): SerializedIndex | null {
    try {
      const parsed = JSON.parse(data.toString('utf8')) as SerializedIndex;
      if (!parsed || parsed.schema !== 2 || !Array.isArray(parsed.nodes)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  /** Files whose upload was interrupted; the transfer manager re-enqueues them at boot. */
  pendingUploads(): DriveNode[] {
    return [...this.nodes.values()].filter(
      (node) => !node.deleted && node.type === 'file' && node.status !== 'ready' && Boolean(node.stagingPath),
    );
  }
}
