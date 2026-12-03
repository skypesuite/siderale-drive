// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Storage abstraction over the Telegram side of the drive.
 * Implementations: TelegramRemoteStore (real MTProto via GramJS) and
 * MockRemoteStore (local filesystem, used for development and tests).
 */

export interface RemoteChannel {
  id: string;
  title: string;
  /** Telegram access hash, persisted to resolve the channel after a new login. */
  accessHash?: string;
}

export interface RemoteChunk {
  channelId: string;
  messageId: number;
  size: number;
}

export interface RemoteIndexMessage {
  messageId: number;
  generation: number;
  deviceId: string;
  updatedAt: number;
  size: number;
}

export interface RemoteStore {
  /**
   * Registers a persisted access hash so the channel can be resolved with
   * `channels.getChannels` even when Telegram's dialog list does not include it
   * yet (common right after a new QR login).
   */
  registerChannelAccess?(channelId: string, accessHash: string): void;
  /** Returns true when the channel can be resolved with the current session. */
  resolveRemoteChannel?(channelId: string): Promise<boolean>;
  /** Finds the private drive channel or creates it (exact title + marker about). */
  ensureDriveChannel(title: string, about: string): Promise<RemoteChannel>;
  /** Creates a dedicated private channel for a top-level folder. */
  createFolderChannel(title: string): Promise<RemoteChannel>;
  /** Returns the maximum upload size for one Telegram message (2 GiB free / 4 GiB premium). */
  fileLimitBytes(): number;
  uploadBuffer(
    channelId: string,
    data: Buffer,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
  ): Promise<RemoteChunk>;
  uploadFile(
    channelId: string,
    filePath: string,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
  ): Promise<RemoteChunk>;
  /** Downloads a byte range from a previously uploaded document. */
  downloadRange(chunk: RemoteChunk, offset: number, length: number): Promise<Buffer>;
  downloadAll(chunk: RemoteChunk): Promise<Buffer>;
  deleteMessages(channelId: string, messageIds: number[]): Promise<void>;
  /** Lists channels the account can use (own broadcast channels and groups). */
  listChannels(): Promise<RemoteChannel[]>;
  /** Latest index messages, newest generation first. */
  listIndexMessages(channelId: string): Promise<RemoteIndexMessage[]>;
  /** Uploads an index generation as a document in the drive channel. */
  uploadIndex(channelId: string, generation: number, deviceId: string, data: Buffer): Promise<RemoteIndexMessage>;
  /** Downloads the index payload of a given message. */
  downloadIndexMessage(chunk: RemoteChunk): Promise<Buffer>;
  /** Read-only enumeration of media in Saved Messages / user channels for the sync page. */
  listSyncMedia(channelIds: string[]): Promise<RemoteSyncMedia[]>;
  close(): Promise<void>;
}

export interface RemoteSyncMedia {
  channelId: string;
  channelTitle: string;
  kind: 'image' | 'video' | 'audio' | 'document' | 'other';
  messageId: number;
  date: number;
  size: number;
  fileName: string;
}
