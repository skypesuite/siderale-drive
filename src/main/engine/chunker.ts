// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createReadStream } from 'node:fs';

/**
 * Telegram uploads are split into 16 MiB parts. Small enough for low-latency
 * ranged reads (video seeking, thumbnails) and for resumable uploads, large
 * enough to keep the number of stored messages reasonable for personal use.
 */
export const DEFAULT_CHUNK_SIZE = 16 * 1024 * 1024;

export function chunkCount(size: number, chunkSize = DEFAULT_CHUNK_SIZE): number {
  if (size <= 0) return 0;
  return Math.ceil(size / chunkSize);
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await pipeline(createReadStream(filePath), hash);
  return hash.digest('hex');
}

export function sha256Buffer(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function* readChunks(
  filePath: string,
  chunkSize = DEFAULT_CHUNK_SIZE,
): AsyncGenerator<{ index: number; offset: number; data: Buffer }> {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    let offset = 0;
    let index = 0;
    while (offset < stat.size) {
      const length = Math.min(chunkSize, stat.size - offset);
      const data = Buffer.allocUnsafe(length);
      let read = 0;
      while (read < length) {
        const result = await handle.read(data, read, length - read, offset + read);
        if (result.bytesRead === 0) break;
        read += result.bytesRead;
      }
      yield { index, offset, data: read === length ? data : data.subarray(0, read) };
      offset += read;
      index += 1;
    }
  } finally {
    await handle.close();
  }
}

export function sanitizeName(raw: string): string {
  let name = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/\.+$/, '')
    .trim();
  if (!name || name === '.' || name === '..') name = 'senza-nome';
  if (name.length > 180) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
    name = name.slice(0, 180 - ext.length) + ext;
  }
  const reserved = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
  if (reserved.test(name)) name = `_${name}`;
  return name;
}

export function splitName(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { base: name, ext: '' };
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}

export function uniqueName(desired: string, existing: Set<string>): string {
  if (!existing.has(desired.toLowerCase())) return desired;
  const { base, ext } = splitName(desired);
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${base} (${i})${ext}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})${ext}`;
}
