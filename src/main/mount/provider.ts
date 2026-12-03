// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Contract between the local WebDAV server (used by rclone to expose a real
 * Windows drive letter) and the Siderale storage engine.
 *
 * Paths are virtual POSIX-style paths rooted at "/" (forward slashes, no
 * trailing slash except the root). The provider never sees token or HTTP
 * details: the WebDAV layer is responsible for authentication and path
 * normalisation.
 */
export interface FsNode {
  name: string;
  isDir: boolean;
  size: number;
  /** Modification time, epoch milliseconds. */
  mtimeMs: number;
  /** Creation time, epoch milliseconds. */
  ctimeMs: number;
  /** Stable identifier, unique per file/folder. */
  id: string;
}

export interface ReadHandle {
  size: number;
  /** Reads up to `length` bytes at `offset`; shorter at EOF. */
  read(offset: number, length: number): Promise<Buffer>;
  close(): Promise<void>;
}

export interface WriteHandle {
  /**
   * Writes data at the given offset. Implementations must support
   * out-of-order writes because WebDAV clients may retry ranges.
   */
  write(offset: number, data: Buffer): Promise<void>;
  /** Finalises the upload; must be idempotent. */
  finish(): Promise<void>;
  /** Drops the upload without publishing the file. */
  abort(): Promise<void>;
}

export interface DriveProvider {
  stat(path: string): Promise<FsNode | null>;
  list(path: string): Promise<FsNode[]>;
  openRead(path: string): Promise<ReadHandle>;
  /**
   * Creates or replaces a file and returns a write handle. `size` is the
   * expected final size when the client announced it, otherwise -1.
   */
  beginWrite(path: string, size: number): Promise<WriteHandle>;
  mkdir(path: string): Promise<void>;
  /** Removes a file or an empty folder. */
  remove(path: string): Promise<void>;
  /** Removes a folder and everything below it. */
  removeTree(path: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  /** Optional server-side copy; clients fall back to read+write when absent. */
  copy?(from: string, to: string): Promise<void>;
}
