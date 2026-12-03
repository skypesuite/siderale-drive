// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import type {
  RemoteChannel,
  RemoteChunk,
  RemoteIndexMessage,
  RemoteStore,
  RemoteSyncMedia,
} from './remote';

interface MockMessage {
  messageId: number;
  channelId: string;
  size: number;
  fileName: string;
  caption: string;
  date: number;
}

/**
 * Local, filesystem-backed implementation of RemoteStore. Used by the
 * `--local-test` mode, the automated tests and the drive self-check: it lets
 * the whole storage engine and the Windows drive be exercised without a
 * Telegram account. It is never used for real user data.
 */
export class MockRemoteStore implements RemoteStore {
  private readonly root: string;
  private readonly dbFile: string;
  private messages: MockMessage[] = [];
  private channels: RemoteChannel[] = [];
  private nextId = 1000;
  private premium = true;

  constructor(dataDir: string) {
    this.root = path.join(dataDir, 'mock-telegram');
    this.dbFile = path.join(this.root, 'messages.json');
    fs.mkdirSync(this.root, { recursive: true });
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.dbFile)) return;
      const parsed = JSON.parse(fs.readFileSync(this.dbFile, 'utf8')) as {
        messages: MockMessage[];
        channels: RemoteChannel[];
        nextId: number;
        premium: boolean;
      };
      this.messages = parsed.messages ?? [];
      this.channels = parsed.channels ?? [];
      this.nextId = parsed.nextId ?? 1000;
      this.premium = parsed.premium ?? true;
    } catch {
      /* fresh store */
    }
  }

  private persist(): void {
    const tmp = `${this.dbFile}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ messages: this.messages, channels: this.channels, nextId: this.nextId, premium: this.premium }),
      'utf8',
    );
    fs.renameSync(tmp, this.dbFile);
  }

  private channelDir(channelId: string): string {
    const safe = channelId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = path.join(this.root, 'channels', safe);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private messagePath(message: MockMessage): string {
    return path.join(this.channelDir(message.channelId), `${message.messageId}.bin`);
  }

  private addChannel(title: string): RemoteChannel {
    const id = `-100${++this.nextId}`;
    const channel = { id, title };
    this.channels.push(channel);
    this.persist();
    return channel;
  }

  async ensureDriveChannel(title: string): Promise<RemoteChannel> {
    const marker = 'Siderale Drive storage';
    const existing = this.channels.find((c) => c.title === title);
    if (existing) return existing;
    const channel = this.addChannel(title);
    void marker;
    return channel;
  }

  async createFolderChannel(title: string): Promise<RemoteChannel> {
    return this.addChannel(title);
  }

  fileLimitBytes(): number {
    return this.premium ? 4 * 1024 ** 3 : 2 * 1024 ** 3;
  }

  async uploadBuffer(
    channelId: string,
    data: Buffer,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
  ): Promise<RemoteChunk> {
    const messageId = ++this.nextId;
    const record: MockMessage = {
      messageId,
      channelId,
      size: data.length,
      fileName,
      caption,
      date: Date.now(),
    };
    fs.writeFileSync(this.messagePath(record), data);
    this.messages.push(record);
    this.persist();
    onProgress?.(data.length, data.length);
    return { channelId, messageId, size: data.length };
  }

  async uploadFile(
    channelId: string,
    filePath: string,
    fileName: string,
    caption: string,
    onProgress?: (sent: number, total: number) => void,
  ): Promise<RemoteChunk> {
    const stat = fs.statSync(filePath);
    const messageId = ++this.nextId;
    const record: MockMessage = { messageId, channelId, size: stat.size, fileName, caption, date: Date.now() };
    fs.copyFileSync(filePath, this.messagePath(record));
    this.messages.push(record);
    this.persist();
    onProgress?.(stat.size, stat.size);
    return { channelId, messageId, size: stat.size };
  }

  private requireMessage(channelId: string, messageId: number): MockMessage {
    const message = this.messages.find((m) => m.channelId === channelId && m.messageId === messageId);
    if (!message) throw new Error('E_REMOTE_MESSAGE_MISSING');
    return message;
  }

  async downloadRange(chunk: RemoteChunk, offset: number, length: number): Promise<Buffer> {
    const message = this.requireMessage(chunk.channelId, chunk.messageId);
    const full = fs.readFileSync(this.messagePath(message));
    return full.subarray(offset, Math.min(full.length, offset + length));
  }

  async downloadAll(chunk: RemoteChunk): Promise<Buffer> {
    return this.downloadRange(chunk, 0, chunk.size);
  }

  async deleteMessages(channelId: string, messageIds: number[]): Promise<void> {
    const ids = new Set(messageIds);
    const keep: MockMessage[] = [];
    for (const message of this.messages) {
      if (message.channelId === channelId && ids.has(message.messageId)) {
        try {
          fs.unlinkSync(this.messagePath(message));
        } catch {
          /* already gone */
        }
      } else {
        keep.push(message);
      }
    }
    this.messages = keep;
    this.persist();
  }

  async listChannels(): Promise<RemoteChannel[]> {
    return this.channels.map((c) => ({ ...c }));
  }

  async listIndexMessages(channelId: string): Promise<RemoteIndexMessage[]> {
    return this.messages
      .filter((m) => m.channelId === channelId && m.caption.startsWith('SIDERALE_INDEX:'))
      .map((m) => {
        const [, generation, deviceId, updatedAt] = m.caption.split(':');
        return {
          messageId: m.messageId,
          generation: Number(generation) || 0,
          deviceId: deviceId ?? '',
          updatedAt: Number(updatedAt) || m.date,
          size: m.size,
        };
      })
      .sort((a, b) => b.generation - a.generation);
  }

  async uploadIndex(channelId: string, generation: number, deviceId: string, data: Buffer): Promise<RemoteIndexMessage> {
    const caption = `SIDERALE_INDEX:${generation}:${deviceId}:${Date.now()}:`;
    const chunk = await this.uploadBuffer(channelId, data, `siderale-index-${generation}.json.gz`, caption);
    return { messageId: chunk.messageId, generation, deviceId, updatedAt: Date.now(), size: chunk.size };
  }

  async downloadIndexMessage(chunk: RemoteChunk): Promise<Buffer> {
    return this.downloadAll(chunk);
  }

  async listSyncMedia(channelIds: string[]): Promise<RemoteSyncMedia[]> {
    const out: RemoteSyncMedia[] = [];
    const kinds: RemoteSyncMedia['kind'][] = ['image', 'video', 'document', 'audio'];
    for (const channelId of channelIds) {
      const channel = this.channels.find((c) => c.id === channelId) ?? { id: channelId, title: 'Messaggi salvati' };
      for (let i = 0; i < 6; i++) {
        out.push({
          channelId,
          channelTitle: channel.title,
          kind: kinds[i % kinds.length]!,
          messageId: 5000 + i,
          date: Date.now() - i * 86400000,
          size: (i + 1) * 1_500_000,
          fileName: `${channel.title.toLowerCase().replace(/\s+/g, '-')}-${i + 1}`,
        });
      }
    }
    return out;
  }

  async close(): Promise<void> {
    /* nothing to close */
  }
}
