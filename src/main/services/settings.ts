// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import fs from 'node:fs';
import path from 'node:path';
import type { Settings } from '../../shared/types';

export const GIB = 1024 ** 3;

export const DEFAULT_SETTINGS: Settings = {
  language: 'auto',
  driveLetter: 'S',
  autoMount: true,
  startWithWindows: false,
  minimizeToTray: true,
  cacheMaxBytes: 8 * GIB,
  stagingMaxBytes: 24 * GIB,
  uploadConcurrency: 1,
  downloadConcurrency: 2,
  speedLimitKBps: 0,
  spaceWarnBytes: 50 * GIB,
  encryptionEnabled: false,
  channelTitle: 'Siderale Drive',
  topLevelChannelsEnabled: false,
  syncEnabled: false,
  syncChannelIds: [],
  deviceName: '',
  apiSource: 'none',
  apiId: null,
  reduceMotion: false,
};

const RESERVED_LETTERS = new Set(['A', 'B', 'C', 'D']);

export function isValidDriveLetter(letter: string): boolean {
  return /^[E-Z]$/.test(letter.toUpperCase()) && !RESERVED_LETTERS.has(letter.toUpperCase());
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? Math.floor(value) : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Coerces an untrusted settings patch into a valid Settings object. */
export function sanitizeSettings(input: Partial<Settings>, base: Settings): Settings {
  const next: Settings = { ...base };
  if (input.language === 'auto' || input.language === 'it' || input.language === 'en') next.language = input.language;
  if (typeof input.driveLetter === 'string' && isValidDriveLetter(input.driveLetter)) {
    next.driveLetter = input.driveLetter.toUpperCase();
  }
  if (typeof input.autoMount === 'boolean') next.autoMount = input.autoMount;
  if (typeof input.startWithWindows === 'boolean') next.startWithWindows = input.startWithWindows;
  if (typeof input.minimizeToTray === 'boolean') next.minimizeToTray = input.minimizeToTray;
  if (typeof input.reduceMotion === 'boolean') next.reduceMotion = input.reduceMotion;
  if (input.cacheMaxBytes !== undefined) next.cacheMaxBytes = clampInt(input.cacheMaxBytes, 256 * 1024 ** 2, 512 * GIB, base.cacheMaxBytes);
  if (input.stagingMaxBytes !== undefined) next.stagingMaxBytes = clampInt(input.stagingMaxBytes, 1024 ** 3, 512 * GIB, base.stagingMaxBytes);
  if (input.uploadConcurrency !== undefined) next.uploadConcurrency = clampInt(input.uploadConcurrency, 1, 2, base.uploadConcurrency);
  if (input.downloadConcurrency !== undefined) next.downloadConcurrency = clampInt(input.downloadConcurrency, 1, 4, base.downloadConcurrency);
  if (input.speedLimitKBps !== undefined) next.speedLimitKBps = clampInt(input.speedLimitKBps, 0, 1_000_000, base.speedLimitKBps);
  if (input.spaceWarnBytes !== undefined) next.spaceWarnBytes = clampInt(input.spaceWarnBytes, 1024 ** 3, 2 * 1024 * GIB, base.spaceWarnBytes);
  if (typeof input.encryptionEnabled === 'boolean') next.encryptionEnabled = input.encryptionEnabled;
  if (typeof input.channelTitle === 'string') {
    const title = input.channelTitle.trim().slice(0, 64);
    if (title.length >= 1) next.channelTitle = title;
  }
  if (typeof input.topLevelChannelsEnabled === 'boolean') next.topLevelChannelsEnabled = input.topLevelChannelsEnabled;
  if (typeof input.syncEnabled === 'boolean') next.syncEnabled = input.syncEnabled;
  if (Array.isArray(input.syncChannelIds)) {
    next.syncChannelIds = input.syncChannelIds.filter((id): id is string => typeof id === 'string').slice(0, 200);
  }
  if (typeof input.deviceName === 'string') next.deviceName = input.deviceName.trim().slice(0, 48);
  if (input.apiId !== undefined && input.apiId !== null) {
    const id = clampInt(input.apiId, 1, Number.MAX_SAFE_INTEGER, 0);
    if (id > 0) next.apiId = id;
  }
  return next;
}

export class SettingsStore {
  private settings: Settings;
  private readonly file: string;
  private listeners = new Set<(settings: Settings) => void>();

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.file = path.join(dataDir, 'settings.json');
    this.settings = this.load();
  }

  private load(): Settings {
    try {
      if (!fs.existsSync(this.file)) return { ...DEFAULT_SETTINGS };
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<Settings>;
      return sanitizeSettings(raw, { ...DEFAULT_SETTINGS });
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private persist(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.settings, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  get(): Settings {
    return { ...this.settings };
  }

  update(patch: Partial<Settings>): Settings {
    this.settings = sanitizeSettings(patch, this.settings);
    this.persist();
    for (const listener of this.listeners) listener(this.get());
    return this.get();
  }

  reset(): Settings {
    this.settings = { ...DEFAULT_SETTINGS };
    this.persist();
    for (const listener of this.listeners) listener(this.get());
    return this.get();
  }

  onChange(listener: (settings: Settings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
