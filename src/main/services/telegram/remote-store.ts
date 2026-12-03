// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * `RemoteStore` implementation backed by a logged-in GramJS client.
 *
 * Everything here speaks raw MTProto through the official `telegram` package:
 * files live as documents inside private broadcast channels, the drive index is
 * a set of tagged document captions, and reads use `upload.getFile` directly so
 * we can download arbitrary byte ranges without materialising whole files.
 */

import fs from 'node:fs';
import { Api, TelegramClient } from 'telegram';
import { CustomFile } from 'telegram/client/uploads';
import type { Dialog } from 'telegram/tl/custom/dialog';
import type { TotalList } from 'telegram/Helpers';
import type {
  RemoteChannel,
  RemoteChunk,
  RemoteIndexMessage,
  RemoteStore,
  RemoteSyncMedia,
} from '../../engine/remote';
import {
  buildIndexCaption,
  extractFloodSeconds,
  fileLimitBytes,
  getFileMigrateDc,
  idToString,
  isFileReferenceExpiredError,
  longToNumber,
  mapTelegramError,
  parseIndexCaption,
  scrubForLog,
} from './helpers';

/** Marker written into every channel `about` so a drive channel can be recognised. */
export const DRIVE_ABOUT_MARKER = 'Siderale Drive storage';
/** Suffix appended to per-folder channel titles. */
export const FOLDER_CHANNEL_SUFFIX = ' · Siderale';

const TITLE_MAX_CHARS = 128;
const ABOUT_MAX_CHARS = 255;
const CAPTION_MAX_CHARS = 900;
/** `upload.getFile` accepts at most ~1 MiB; 512 KiB is the safe, Telegram-friendly sweet spot. */
const DOWNLOAD_REQUEST_BYTES = 512 * 1024;
const MIB = 1024 * 1024;
/** `upload.getFile` offsets must be aligned to the minimum chunk size. */
const FILE_OFFSET_ALIGNMENT = 4096;
const UPLOAD_WORKERS = 1;
const DEFAULT_INTER_CHUNK_DELAY_MS = 300;
const DEFAULT_MAX_FLOOD_WAIT_SECONDS = 300;
const FLOOD_RETRY_ATTEMPTS = 4;
const DIALOG_PAGE_LIMIT = 200;
const DIALOG_CACHE_MS = 60_000;
const SYNC_PAGE_LIMIT = 200;
const INDEX_PAGE_LIMIT = 200;
const INDEX_SCAN_LIMIT = 1000;
const DELETE_BATCH_SIZE = 100;

export interface TelegramRemoteStoreOptions {
  onLog(level: 'debug' | 'info' | 'warn' | 'error', message: string): void;
  onFloodWait(seconds: number, operation: string): void;
  /** Must reflect the currently logged-in account. */
  isPremium(): boolean;
  /** Delay between consecutive uploads, in ms. Defaults to 300 ms. */
  interChunkDelayMs?: number;
  /** Cap for a single flood-wait sleep. Defaults to 300 s. */
  maxFloodWaitSeconds?: number;
}

interface DocumentLocation {
  id: Api.long;
  accessHash: Api.long;
  fileReference: Buffer;
  size: number;
  dcId: number;
}

type DialogsPage = TotalList<Dialog>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function documentOf(message: unknown): Api.Document | null {
  if (message === null || typeof message !== 'object') return null;
  const document = (message as { document?: unknown }).document;
  return document instanceof Api.Document ? document : null;
}

function photoSizeBytes(photo: unknown): number {
  if (photo === null || typeof photo !== 'object') return 0;
  const sizes = (photo as { sizes?: unknown }).sizes;
  if (!Array.isArray(sizes)) return 0;
  let best = 0;
  for (const entry of sizes) {
    if (entry === null || typeof entry !== 'object') continue;
    const size = (entry as { size?: unknown }).size;
    if (typeof size === 'number' && size > best) best = size;
    const progressive = (entry as { sizes?: unknown }).sizes;
    if (Array.isArray(progressive)) {
      for (const value of progressive) {
        if (typeof value === 'number' && value > best) best = value;
      }
    }
  }
  return best;
}

function documentFileName(document: Api.Document): string | null {
  for (const attribute of document.attributes) {
    if (attribute instanceof Api.DocumentAttributeFilename) {
      const name = attribute.fileName.trim();
      if (name.length > 0) return name;
    }
  }
  return null;
}

function extensionFromMime(mimeType: string): string {
  const subtype = mimeType.toLowerCase().split('/')[1] ?? '';
  const clean = subtype.replace(/[^a-z0-9]+/g, '').slice(0, 8);
  return clean.length > 0 ? clean : 'bin';
}

function documentKind(document: Api.Document): RemoteSyncMedia['kind'] {
  let video = false;
  let audio = false;
  let other = false;
  for (const attribute of document.attributes) {
    if (attribute instanceof Api.DocumentAttributeVideo) video = true;
    else if (attribute instanceof Api.DocumentAttributeAudio) audio = true;
    else if (attribute instanceof Api.DocumentAttributeSticker || attribute instanceof Api.DocumentAttributeAnimated) other = true;
  }
  if (video) return 'video';
  if (audio) return 'audio';
  if (other) return 'other';
  const mime = document.mimeType.toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

function clampText(value: string, maxChars: number): string {
  const characters = Array.from(value);
  return characters.length <= maxChars ? value : characters.slice(0, maxChars).join('');
}

function buildChannelAbout(description?: string): string {
  const extra = (description ?? '').trim();
  return clampText(extra.length > 0 ? `${DRIVE_ABOUT_MARKER} · ${extra}` : DRIVE_ABOUT_MARKER, ABOUT_MAX_CHARS);
}

export class TelegramRemoteStore implements RemoteStore {
  private readonly entityCache = new Map<string, Api.Channel>();
  private readonly driveChannels = new Map<string, RemoteChannel>();
  private readonly folderChannels = new Map<string, RemoteChannel>();
  private readonly channelAccess = new Map<string, bigint>();
  private readonly createdChannelIds = new Set<string>();
  private readonly documentLocations = new Map<string, DocumentLocation>();
  private readonly indexCache = new Map<string, RemoteIndexMessage[]>();
  private readonly interChunkDelayMs: number;
  private readonly maxFloodWaitSeconds: number;

  private dialogs: DialogsPage | null = null;
  private dialogsAt = 0;
  private uploadChain: Promise<unknown> = Promise.resolve();
  private lastUploadAt = 0;
  private closed = false;

  constructor(
    private readonly client: TelegramClient,
    private readonly options: TelegramRemoteStoreOptions,
  ) {
    this.interChunkDelayMs = Math.max(0, options.interChunkDelayMs ?? DEFAULT_INTER_CHUNK_DELAY_MS);
    this.maxFloodWaitSeconds = Math.max(1, options.maxFloodWaitSeconds ?? DEFAULT_MAX_FLOOD_WAIT_SECONDS);
  }

  // ---------------------------------------------------------------- limits --

  /**
   * 1.9 GiB for free accounts, 3.9 GiB for Premium (see helpers.ts for the
   * reasoning: both stay below Telegram's 2000/4000 MiB message limits).
   */
  fileLimitBytes(): number {
    return fileLimitBytes(this.options.isPremium());
  }

  // -------------------------------------------------------------- channels --

  async ensureDriveChannel(title: string, about: string): Promise<RemoteChannel> {
    this.assertOpen();
    const normalizedTitle = clampText((title || 'Siderale Drive').trim(), TITLE_MAX_CHARS) || 'Siderale Drive';
    const cached = this.driveChannels.get(normalizedTitle);
    if (cached) return { ...cached };
    const existing = await this.findChannelByTitle(normalizedTitle);
    if (existing) {
      this.driveChannels.set(normalizedTitle, existing);
      return { ...existing };
    }
    const channel = await this.createBroadcastChannel(normalizedTitle, buildChannelAbout(about));
    const remote: RemoteChannel = {
      id: this.channelIdOf(channel),
      title: channel.title || normalizedTitle,
      accessHash: this.accessHashOf(channel),
    };
    this.driveChannels.set(normalizedTitle, remote);
    this.createdChannelIds.add(remote.id);
    this.log('info', `Created drive channel "${remote.title}"`);
    return { ...remote };
  }

  async createFolderChannel(title: string): Promise<RemoteChannel> {
    this.assertOpen();
    const folderName = (title || 'Cartella').trim() || 'Cartella';
    const folderTitle = clampText(`${folderName}${FOLDER_CHANNEL_SUFFIX}`, TITLE_MAX_CHARS);
    const cached = this.folderChannels.get(folderTitle);
    if (cached) return { ...cached };
    const existing = await this.findChannelByTitle(folderTitle);
    if (existing) {
      this.folderChannels.set(folderTitle, existing);
      return { ...existing };
    }
    const channel = await this.createBroadcastChannel(folderTitle, buildChannelAbout(`Private folder for ${folderName}`));
    const remote: RemoteChannel = {
      id: this.channelIdOf(channel),
      title: channel.title || folderTitle,
      accessHash: this.accessHashOf(channel),
    };
    this.folderChannels.set(folderTitle, remote);
    this.createdChannelIds.add(remote.id);
    this.log('info', `Created folder channel "${remote.title}"`);
    return { ...remote };
  }

  async listChannels(): Promise<RemoteChannel[]> {
    this.assertOpen();
    const dialogs = await this.ensureDialogs(true);
    const seen = new Set<string>();
    const channels: RemoteChannel[] = [];
    for (const dialog of dialogs) {
      const entity = dialog.entity;
      if (!(entity instanceof Api.Channel)) continue;
      if (entity.broadcast !== true || entity.left === true) continue;
      const id = this.channelIdOf(entity);
      if (seen.has(id)) continue;
      const createdByUs = entity.creator === true || this.createdChannelIds.has(id);
      if (!createdByUs) continue;
      seen.add(id);
      channels.push({ id, title: entity.title || 'Channel', accessHash: this.accessHashOf(entity) });
    }
    channels.sort((left, right) => left.title.localeCompare(right.title));
    return channels;
  }

  // --------------------------------------------------------------- uploads --

  async uploadBuffer(
    channelId: string,
    data: Buffer,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
  ): Promise<RemoteChunk> {
    this.assertOpen();
    const total = data.length;
    this.assertUploadSize(total);
    // Quirk in GramJS 2.26: buffered CustomFile uploads larger than
    // `maxBufferSize` (20 MiB default) try to read from `CustomFile.path`,
    // which is empty for in-memory buffers. Force the in-memory path.
    return this.uploadDocument(channelId, total, () => new CustomFile(fileName, total, '', data), fileName, caption, onProgress, total);
  }

  async uploadFile(
    channelId: string,
    filePath: string,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
  ): Promise<RemoteChunk> {
    this.assertOpen();
    let stats: fs.Stats;
    try {
      stats = await fs.promises.stat(filePath);
    } catch {
      throw new Error('E_FILE_NOT_FOUND');
    }
    if (!stats.isFile()) throw new Error('E_FILE_NOT_FOUND');
    this.assertUploadSize(stats.size);
    const size = stats.size;
    // Large file-path uploads are streamed from disk by GramJS (default
    // maxBufferSize), so no extra parameter is needed here.
    return this.uploadDocument(channelId, size, () => new CustomFile(fileName, size, filePath), fileName, caption, onProgress);
  }

  private async uploadDocument(
    channelId: string,
    totalSize: number,
    makeFile: () => CustomFile,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
    maxBufferSize?: number,
  ): Promise<RemoteChunk> {
    return this.serializedUpload(async () => {
      await this.politeDelay();
      const normalizedId = this.normalizeChannelId(channelId);
      const entity = await this.resolveChannel(normalizedId);
      const progress = onProgress
        ? (fraction: number): void => {
            const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
            onProgress(Math.min(totalSize, Math.round(clamped * totalSize)), totalSize);
          }
        : undefined;
      const inputFile = await this.withFloodRetry('upload', () =>
        this.client.uploadFile({
          file: makeFile(),
          workers: UPLOAD_WORKERS,
          onProgress: progress,
          ...(maxBufferSize === undefined ? {} : { maxBufferSize }),
        }),
      );
      const message = await this.withFloodRetry('send', () =>
        this.client.sendFile(entity, {
          file: inputFile,
          caption: clampText(caption, CAPTION_MAX_CHARS),
          forceDocument: true,
          supportsStreaming: true,
          attributes: [new Api.DocumentAttributeFilename({ fileName })],
          workers: UPLOAD_WORKERS,
        }),
      );
      const document = documentOf(message);
      const size = document ? longToNumber(document.size) : 0;
      if (document) this.rememberDocument(normalizedId, message.id, document);
      this.lastUploadAt = Date.now();
      this.log('debug', `Uploaded document to ${normalizedId} (message ${message.id}, ${size || totalSize} bytes)`);
      return { channelId: normalizedId, messageId: message.id, size: size > 0 ? size : totalSize };
    });
  }

  async uploadIndex(channelId: string, generation: number, deviceId: string, data: Buffer): Promise<RemoteIndexMessage> {
    const updatedAt = Date.now();
    const caption = buildIndexCaption(generation, deviceId, updatedAt);
    const parsed = parseIndexCaption(caption);
    const fileName = `siderale-index-${Math.max(0, Math.floor(generation))}-${updatedAt}.bin`;
    const chunk = await this.uploadBuffer(channelId, data, fileName, caption);
    this.indexCache.delete(this.normalizeChannelId(channelId));
    return {
      messageId: chunk.messageId,
      generation: parsed?.generation ?? Math.max(0, Math.floor(generation)),
      deviceId: parsed?.deviceId ?? deviceId,
      updatedAt: parsed?.updatedAt ?? updatedAt,
      size: chunk.size,
    };
  }

  async downloadIndexMessage(chunk: RemoteChunk): Promise<Buffer> {
    return this.downloadAll(chunk);
  }

  // ------------------------------------------------------------ enumerates --

  async listIndexMessages(channelId: string): Promise<RemoteIndexMessage[]> {
    this.assertOpen();
    const normalizedId = this.normalizeChannelId(channelId);
    const cached = this.indexCache.get(normalizedId);
    if (cached) return cached.map((entry) => ({ ...entry }));
    const entity = await this.resolveChannel(normalizedId);
    const found: RemoteIndexMessage[] = [];
    let offsetId: number | undefined;
    let scanned = 0;
    while (scanned < INDEX_SCAN_LIMIT) {
      const params = offsetId === undefined ? { limit: INDEX_PAGE_LIMIT } : { limit: INDEX_PAGE_LIMIT, offsetId };
      const page = await this.withFloodRetry('index', () => this.client.getMessages(entity, params));
      if (page.length === 0) break;
      for (const message of page) {
        const parsed = parseIndexCaption(message.message);
        const document = documentOf(message);
        if (!parsed || !document) continue;
        found.push({
          messageId: message.id,
          generation: parsed.generation,
          deviceId: parsed.deviceId,
          updatedAt: parsed.updatedAt,
          size: longToNumber(document.size),
        });
      }
      scanned += page.length;
      const last = page[page.length - 1];
      if (!last || page.length < INDEX_PAGE_LIMIT || last.id <= 0) break;
      offsetId = last.id;
    }
    found.sort((left, right) => right.generation - left.generation || right.updatedAt - left.updatedAt || right.messageId - left.messageId);
    this.indexCache.set(normalizedId, found);
    return found.map((entry) => ({ ...entry }));
  }

  async listSyncMedia(channelIds: string[]): Promise<RemoteSyncMedia[]> {
    this.assertOpen();
    const result: RemoteSyncMedia[] = [];
    const seenChannels = new Set<string>();
    for (const rawId of channelIds) {
      const normalizedId = this.normalizeChannelId(rawId);
      if (seenChannels.has(normalizedId)) continue;
      seenChannels.add(normalizedId);
      let entity: Api.Channel | 'me';
      try {
        entity = await this.resolveChannel(normalizedId);
      } catch (error) {
        this.log('warn', `Sync: skipping channel (${mapTelegramError(error).code})`);
        continue;
      }
      const channelTitle = entity === 'me' ? 'Saved Messages' : entity.title || 'Channel';
      const seenMessages = new Set<number>();
      const filters: Api.TypeMessagesFilter[] = [new Api.InputMessagesFilterPhotoVideo(), new Api.InputMessagesFilterDocument()];
      for (const filter of filters) {
        let messages: TotalList<Api.Message>;
        try {
          messages = await this.withFloodRetry('sync', () =>
            this.client.getMessages(entity, { limit: SYNC_PAGE_LIMIT, filter }),
          );
        } catch (error) {
          this.log('warn', `Sync: unable to read ${channelTitle} (${mapTelegramError(error).code})`);
          continue;
        }
        for (const message of messages) {
          if (seenMessages.has(message.id)) continue;
          seenMessages.add(message.id);
          const entry = this.syncMediaFromMessage(normalizedId, channelTitle, message);
          if (entry) result.push(entry);
        }
      }
    }
    result.sort((left, right) => right.date - left.date || right.messageId - left.messageId);
    return result;
  }

  private syncMediaFromMessage(channelId: string, channelTitle: string, message: Api.Message): RemoteSyncMedia | null {
    const media = (message as { media?: unknown }).media;
    const messageId = message.id;
    const date = typeof message.date === 'number' && message.date > 0 ? message.date * 1000 : Date.now();
    if (media instanceof Api.MessageMediaPhoto) {
      return {
        channelId,
        channelTitle,
        kind: 'image',
        messageId,
        date,
        size: photoSizeBytes(media.photo),
        fileName: `photo_${messageId}.jpg`,
      };
    }
    if (media instanceof Api.MessageMediaDocument) {
      const document = media.document;
      if (!(document instanceof Api.Document)) return null;
      const kind = documentKind(document);
      const fileName = documentFileName(document) ?? `${kind}-${messageId}.${extensionFromMime(document.mimeType)}`;
      return {
        channelId,
        channelTitle,
        kind,
        messageId,
        date,
        size: longToNumber(document.size),
        fileName,
      };
    }
    return null;
  }

  // ------------------------------------------------------------ downloads --

  async downloadRange(chunk: RemoteChunk, offset: number, length: number): Promise<Buffer> {
    this.assertOpen();
    const startOffset = Math.max(0, Math.floor(Number.isFinite(offset) ? offset : 0));
    const totalLength = Math.max(0, Math.floor(Number.isFinite(length) ? length : 0));
    if (totalLength === 0) return Buffer.alloc(0);
    const normalizedId = this.normalizeChannelId(chunk.channelId);
    const target: RemoteChunk = { ...chunk, channelId: normalizedId };
    let document = await this.resolveDocument(target);
    const documentSize = chunk.size > 0 ? chunk.size : document.size;
    const parts: Buffer[] = [];
    const end = startOffset + totalLength;
    let cursor = startOffset;
    let refreshedFileReference = false;
    while (cursor < end) {
      this.assertOpen();
      const alignedOffset = cursor - (cursor % FILE_OFFSET_ALIGNMENT);
      const trim = cursor - alignedOffset;
      // Telegram rejects requests whose limit overshoots the end of the
      // document (except for the minimum 4096-byte tail block), and only
      // accepts limits that are multiples of 4096. Clamp accordingly.
      const remaining = documentSize - alignedOffset;
      if (remaining <= 0) break;
      // Telegram's getFile API rejects requests that cross a 1 MiB boundary of
      // the document (LIMIT_INVALID), and limits must be powers of two times
      // 4096. Clamp to the next boundary and to the remaining document bytes.
      const nextMiB = (Math.floor(alignedOffset / MIB) + 1) * MIB;
      const distance = Math.min(remaining, nextMiB - alignedOffset);
      let requestLimit = FILE_OFFSET_ALIGNMENT;
      while (requestLimit * 2 <= DOWNLOAD_REQUEST_BYTES && requestLimit * 2 <= distance) requestLimit *= 2;
      try {
        const bytes = await this.withFloodRetry('download', () => this.requestFileChunk(document, alignedOffset, requestLimit));
        if (bytes.length === 0) break;
        const from = Math.min(trim, bytes.length);
        const take = Math.min(bytes.length - from, end - cursor);
        if (take <= 0) break;
        parts.push(bytes.subarray(from, from + take));
        cursor += take;
        if (bytes.length < requestLimit) break;
      } catch (error) {
        if (isFileReferenceExpiredError(error) && !refreshedFileReference) {
          refreshedFileReference = true;
          this.documentLocations.delete(this.documentKey(normalizedId, chunk.messageId));
          document = await this.resolveDocument(target);
          continue;
        }
        throw error;
      }
    }
    return Buffer.concat(parts);
  }

  async downloadAll(chunk: RemoteChunk): Promise<Buffer> {
    this.assertOpen();
    const normalizedId = this.normalizeChannelId(chunk.channelId);
    const target: RemoteChunk = { ...chunk, channelId: normalizedId };
    let size = Math.max(0, Math.floor(chunk.size));
    if (size === 0) {
      const document = await this.resolveDocument(target);
      size = document.size;
    }
    return this.downloadRange(target, 0, size);
  }

  private async requestFileChunk(document: DocumentLocation, offset: number, limit: number): Promise<Buffer> {
    const location = new Api.InputDocumentFileLocation({
      id: document.id,
      accessHash: document.accessHash,
      fileReference: document.fileReference,
      thumbSize: '',
    });
    const request = new Api.upload.GetFile({
      location,
      offset: offset as unknown as Api.long,
      limit,
    });
    let result: Api.upload.TypeFile;
    try {
      result = await this.client.invoke(request);
    } catch (error) {
      const dcId = getFileMigrateDc(error);
      if (dcId === null) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('LIMIT_INVALID')) {
          this.log('warn', `getFile LIMIT_INVALID offset=${offset} limit=${limit} blockSize=${FILE_OFFSET_ALIGNMENT}`);
        }
        throw error;
      }
      const sender = await this.client.getSender(dcId);
      result = await this.client.invokeWithSender(request, sender);
    }
    if (result instanceof Api.upload.FileCdnRedirect) {
      throw new Error('E_CDN_UNSUPPORTED');
    }
    if (!(result instanceof Api.upload.File)) {
      throw new Error('E_DOWNLOAD_FAILED');
    }
    return Buffer.from(result.bytes);
  }

  private async resolveDocument(chunk: RemoteChunk): Promise<DocumentLocation> {
    const key = this.documentKey(chunk.channelId, chunk.messageId);
    const cached = this.documentLocations.get(key);
    if (cached) return cached;
    const entity = await this.resolveChannel(chunk.channelId);
    const messages = await this.withFloodRetry('resolveDocument', () =>
      this.client.getMessages(entity, { ids: [chunk.messageId] }),
    );
    for (const message of messages) {
      if (!message || typeof message.id !== 'number' || message.id !== chunk.messageId) continue;
      const document = documentOf(message);
      if (!document) continue;
      const location: DocumentLocation = {
        id: document.id,
        accessHash: document.accessHash,
        fileReference: document.fileReference,
        size: longToNumber(document.size) || Math.max(0, chunk.size),
        dcId: typeof document.dcId === 'number' ? document.dcId : 0,
      };
      this.documentLocations.set(key, location);
      return location;
    }
    throw new Error('E_MESSAGE_NOT_FOUND');
  }

  private rememberDocument(channelId: string, messageId: number, document: Api.Document): void {
    this.documentLocations.set(this.documentKey(channelId, messageId), {
      id: document.id,
      accessHash: document.accessHash,
      fileReference: document.fileReference,
      size: longToNumber(document.size),
      dcId: typeof document.dcId === 'number' ? document.dcId : 0,
    });
  }

  private documentKey(channelId: string, messageId: number): string {
    return `${channelId}:${messageId}`;
  }

  // --------------------------------------------------------------- deletes --

  async deleteMessages(channelId: string, messageIds: number[]): Promise<void> {
    this.assertOpen();
    const normalizedId = this.normalizeChannelId(channelId);
    const entity = await this.resolveChannel(normalizedId);
    const unique = Array.from(new Set(messageIds.filter((id) => Number.isInteger(id) && id > 0)));
    for (let start = 0; start < unique.length; start += DELETE_BATCH_SIZE) {
      const batch = unique.slice(start, start + DELETE_BATCH_SIZE);
      await this.withFloodRetry('delete', () => this.client.deleteMessages(entity, batch, { revoke: true }));
    }
    for (const messageId of unique) this.documentLocations.delete(this.documentKey(normalizedId, messageId));
  }

  // ----------------------------------------------------------------- close --

  /** Clears caches. Does not disconnect the client (the service owns it). */
  async close(): Promise<void> {
    this.closed = true;
    this.entityCache.clear();
    this.driveChannels.clear();
    this.folderChannels.clear();
    this.channelAccess.clear();
    this.createdChannelIds.clear();
    this.documentLocations.clear();
    this.indexCache.clear();
    this.dialogs = null;
    this.dialogsAt = 0;
  }

  // -------------------------------------------------------------- internals --

  private assertOpen(): void {
    if (this.closed) throw new Error('E_STORE_CLOSED');
  }

  private assertUploadSize(size: number): void {
    if (!Number.isFinite(size) || size <= 0) throw new Error('E_FILE_EMPTY');
    if (size > this.fileLimitBytes()) throw new Error('E_FILE_TOO_LARGE');
  }

  private log(level: 'debug' | 'info' | 'warn' | 'error', message: string): void {
    try {
      this.options.onLog(level, scrubForLog(message));
    } catch {
      /* logging must never break a transfer */
    }
  }

  private normalizeChannelId(channelId: string | number): string {
    if (typeof channelId === 'number') {
      if (!Number.isFinite(channelId)) return '';
      return channelId < 0 ? String(channelId) : `-100${channelId}`;
    }
    const trimmed = channelId.trim();
    if (trimmed === 'saved' || trimmed === 'me' || trimmed === 'self') return 'saved';
    return trimmed;
  }

  private channelIdOf(channel: Api.Channel): string {
    return `-100${idToString(channel.id)}`;
  }

  private async serializedUpload<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.uploadChain.then(operation, operation);
    this.uploadChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async politeDelay(): Promise<void> {
    const remaining = this.interChunkDelayMs - (Date.now() - this.lastUploadAt);
    if (remaining > 0) await sleep(remaining);
  }

  private async withFloodRetry<T>(operation: string, run: () => Promise<T>, attempts = FLOOD_RETRY_ATTEMPTS): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        const seconds = extractFloodSeconds(error);
        if (seconds === null || attempt >= attempts) throw error;
        const capped = Math.min(seconds, this.maxFloodWaitSeconds);
        this.log('warn', `Telegram flood wait: ${seconds}s on ${operation}, waiting ${capped}s`);
        try {
          this.options.onFloodWait(seconds, operation);
        } catch {
          /* listener errors are not fatal */
        }
        await sleep(capped * 1000);
      }
    }
  }

  private async ensureDialogs(force = false): Promise<DialogsPage> {
    if (!force && this.dialogs && Date.now() - this.dialogsAt < DIALOG_CACHE_MS) return this.dialogs;
    const dialogs = await this.withFloodRetry('dialogs', () => this.client.getDialogs({ limit: DIALOG_PAGE_LIMIT }));
    this.dialogs = dialogs;
    this.dialogsAt = Date.now();
    for (const dialog of dialogs) {
      const entity = dialog.entity;
      if (entity instanceof Api.Channel) this.rememberChannelEntity(this.channelIdOf(entity), entity);
    }
    this.log('debug', `Loaded ${dialogs.length} Telegram dialogs`);
    return dialogs;
  }

  private async resolveChannel(channelId: string): Promise<Api.Channel | 'me'> {
    const normalizedId = this.normalizeChannelId(channelId);
    if (normalizedId === 'saved') return 'me';
    const cached = this.entityCache.get(normalizedId);
    if (cached) return cached;
    // Fast path for a channel persisted from a previous authorization: resolve
    // it by id + access hash even when Telegram's dialog list is stale (right
    // after a new QR login the private channel may not be listed yet).
    const knownAccessHash = this.channelAccess.get(normalizedId);
    if (knownAccessHash !== undefined) {
      try {
        const numericId = normalizedId.startsWith('-100') ? normalizedId.slice(4) : normalizedId.replace(/^-/, '');
        const result = await this.withFloodRetry('resolveChannel', () =>
          this.client.invoke(
            new Api.channels.GetChannels({
              id: [
                new Api.InputChannel({
                  channelId: numericId as unknown as Api.long,
                  accessHash: knownAccessHash.toString() as unknown as Api.long,
                }),
              ],
            }),
          ),
        );
        const channel = (result.chats ?? []).find((chat): chat is Api.Channel => chat instanceof Api.Channel);
        if (channel) return this.rememberChannelEntity(normalizedId, channel);
      } catch (error) {
        this.log('debug', `Channel ${normalizedId} access-hash resolve failed: ${mapTelegramError(error).code}`);
      }
    }
    const dialogs = await this.ensureDialogs();
    for (const dialog of dialogs) {
      const entity = dialog.entity;
      if (entity instanceof Api.Channel && this.channelIdOf(entity) === normalizedId) {
        return this.rememberChannelEntity(normalizedId, entity);
      }
    }
    try {
      const entity = await this.client.getEntity(normalizedId);
      if (entity instanceof Api.Channel) {
        return this.rememberChannelEntity(normalizedId, entity);
      }
    } catch (error) {
      this.log('debug', `Channel ${normalizedId} is not resolvable: ${mapTelegramError(error).code}`);
    }
    throw new Error('E_CHANNEL_NOT_FOUND');
  }

  registerChannelAccess(channelId: string, accessHash: string): void {
    try {
      const normalizedId = this.normalizeChannelId(channelId);
      this.channelAccess.set(normalizedId, BigInt(accessHash));
      this.entityCache.delete(normalizedId);
    } catch {
      /* malformed persisted hash: ignore and fall back to dialogs */
    }
  }

  async resolveRemoteChannel(channelId: string): Promise<boolean> {
    try {
      await this.resolveChannel(channelId);
      return true;
    } catch {
      return false;
    }
  }

  private accessHashOf(channel: Api.Channel): string {
    return channel.accessHash?.toString() ?? '';
  }

  private rememberChannelEntity(normalizedId: string, channel: Api.Channel): Api.Channel {
    this.entityCache.set(normalizedId, channel);
    const accessHash = this.accessHashOf(channel);
    if (accessHash) {
      try {
        this.channelAccess.set(normalizedId, BigInt(accessHash));
      } catch {
        /* ignore */
      }
    }
    return channel;
  }

  private async findChannelByTitle(title: string): Promise<RemoteChannel | null> {
    const dialogs = await this.ensureDialogs();
    const candidates: Api.Channel[] = [];
    for (const dialog of dialogs) {
      const entity = dialog.entity;
      if (entity instanceof Api.Channel && entity.title === title && entity.broadcast === true) candidates.push(entity);
    }
    for (const channel of candidates) {
      const id = this.channelIdOf(channel);
      this.rememberChannelEntity(id, channel);
      if (this.createdChannelIds.has(id)) {
        return { id, title: channel.title || title, accessHash: this.accessHashOf(channel) };
      }
      const about = await this.getChannelAbout(channel);
      if (about.includes(DRIVE_ABOUT_MARKER)) {
        return { id, title: channel.title || title, accessHash: this.accessHashOf(channel) };
      }
    }
    return null;
  }

  private async getChannelAbout(channel: Api.Channel): Promise<string> {
    try {
      const full = await this.withFloodRetry('channelAbout', () =>
        this.client.invoke(new Api.channels.GetFullChannel({ channel })),
      );
      const fullChat = full.fullChat;
      if (fullChat instanceof Api.ChannelFull) return fullChat.about;
      return '';
    } catch (error) {
      this.log('debug', `Unable to read channel about: ${mapTelegramError(error).code}`);
      return '';
    }
  }

  private async createBroadcastChannel(title: string, about: string): Promise<Api.Channel> {
    const result = await this.withFloodRetry('createChannel', () =>
      this.client.invoke(
        new Api.channels.CreateChannel({
          title,
          about,
          broadcast: true,
        }),
      ),
    );
    const channel = this.extractChannelFromUpdates(result);
    if (!channel) throw new Error('E_CHANNEL_CREATE_FAILED');
    this.createdChannelIds.add(this.channelIdOf(channel));
    this.rememberChannelEntity(this.channelIdOf(channel), channel);
    this.dialogsAt = 0;
    return channel;
  }

  private extractChannelFromUpdates(result: Api.TypeUpdates): Api.Channel | null {
    const chats = (result as { chats?: unknown }).chats;
    if (!Array.isArray(chats)) return null;
    const channels: Api.Channel[] = [];
    for (const chat of chats) {
      if (chat instanceof Api.Channel) channels.push(chat);
    }
    const broadcast = channels.find((channel) => channel.broadcast === true);
    return broadcast ?? channels[0] ?? null;
  }
}
