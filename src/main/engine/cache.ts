// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';

interface CacheEntry {
  key: string;
  file: string;
  size: number;
  lastUsed: number;
}

/**
 * Bounded on-disk LRU cache for decrypted chunk data. Keys are unique per
 * uploaded message, so replacing a file never serves stale bytes.
 */
export class ChunkCache {
  private readonly dir: string;
  private entries = new Map<string, CacheEntry>();
  private total = 0;

  constructor(cacheDir: string, private getMaxBytes: () => number) {
    this.dir = path.join(cacheDir, 'chunks');
    fs.mkdirSync(this.dir, { recursive: true });
    this.scan();
  }

  private scan(): void {
    try {
      for (const name of fs.readdirSync(this.dir)) {
        const file = path.join(this.dir, name);
        const stat = fs.statSync(file);
        if (!stat.isFile()) continue;
        const key = name.replace(/\.bin$/, '');
        this.entries.set(key, { key, file, size: stat.size, lastUsed: stat.atimeMs || stat.mtimeMs });
        this.total += stat.size;
      }
      this.evict();
    } catch {
      /* empty cache */
    }
  }

  private fileNameForKey(key: string): string {
    const safe = key.replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(this.dir, `${safe}.bin`);
  }

  get(key: string): Buffer | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    try {
      const data = fs.readFileSync(entry.file);
      entry.lastUsed = Date.now();
      return data;
    } catch {
      this.entries.delete(key);
      this.total -= entry.size;
      return null;
    }
  }

  put(key: string, data: Buffer): void {
    const file = this.fileNameForKey(key);
    try {
      fs.writeFileSync(file, data);
    } catch {
      return;
    }
    const existing = this.entries.get(key);
    if (existing) this.total -= existing.size;
    this.entries.set(key, { key, file, size: data.length, lastUsed: Date.now() });
    this.total += data.length;
    this.evict();
  }

  private evict(): void {
    const max = this.getMaxBytes();
    if (this.total <= max) return;
    const sorted = [...this.entries.values()].sort((a, b) => a.lastUsed - b.lastUsed);
    for (const entry of sorted) {
      if (this.total <= max) break;
      try {
        fs.unlinkSync(entry.file);
      } catch {
        /* ignore */
      }
      this.entries.delete(entry.key);
      this.total -= entry.size;
    }
  }

  /** Removes every cached chunk that belongs to the given Telegram message ids. */
  deleteByMessageIds(messageIds: Iterable<number>): number {
    const wanted = new Set(messageIds);
    if (wanted.size === 0) return 0;
    let removed = 0;
    for (const [key, entry] of [...this.entries]) {
      const sep = key.indexOf(':');
      const messageId = Number(sep >= 0 ? key.slice(0, sep) : key);
      if (!wanted.has(messageId)) continue;
      try {
        fs.unlinkSync(entry.file);
      } catch {
        /* ignore */
      }
      this.entries.delete(key);
      this.total -= entry.size;
      removed += 1;
    }
    return removed;
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      try {
        fs.unlinkSync(entry.file);
      } catch {
        /* ignore */
      }
    }
    this.entries.clear();
    this.total = 0;
  }

  stats(): { bytes: number; entries: number } {
    return { bytes: this.total, entries: this.entries.size };
  }
}

/**
 * Best-effort secure deletion of a staging file: overwrites the first and last
 * block with zeros, then unlinks. This is intentionally bounded (no full
 * multi-GB overwrite) to keep deletions fast; on SSDs, copy-on-write
 * filesystems and Windows NTFS the old blocks may survive, so 100% erasure is
 * not guaranteed. The file is always unlinked so it disappears from the
 * staging folder.
 */
export function secureDeleteFile(file: string | null | undefined, blockBytes = 1024 * 1024): void {
  if (!file) return;
  try {
    const stat = fs.statSync(file);
    if (stat.isFile() && stat.size > 0) {
      const handle = fs.openSync(file, 'r+');
      try {
        const block = Buffer.alloc(Math.min(blockBytes, stat.size));
        fs.writeSync(handle, block, 0, block.length, 0);
        if (stat.size > block.length) {
          fs.writeSync(handle, block, 0, block.length, stat.size - block.length);
        }
        fs.fsyncSync(handle);
      } finally {
        fs.closeSync(handle);
      }
    }
  } catch {
    /* missing or read-only: best effort */
  }
  try {
    fs.unlinkSync(file);
  } catch {
    /* ignore */
  }
}
