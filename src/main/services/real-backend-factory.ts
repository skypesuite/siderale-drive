// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { app } from 'electron';
import path from 'node:path';
import type { Broadcast } from './backend';
import type { Logger } from './logger';
import type { SettingsStore } from './settings';
import type { MountController } from '../engine/mount-controller';
import { RealBackend } from '../engine/real-backend';
import { DpapiSessionVault } from '../engine/session-vault';
import { MountManager, detectWinFsp } from '../mount';
import type { DriveProvider } from '../mount/provider';
import type { DriveStatus } from '../../shared/types';
import { createTelegramService } from './telegram/telegram-service';
import { testAccountSignUpAllowed, testDataCenterFromEnv } from './telegram/helpers';
import type { Credentials } from '../engine/credentials';

class MountAdapter implements MountController {
  private rcloneVersion: string | null = null;
  private driverVersion: string | null = null;
  private driverInstalled = false;
  private readonly manager: MountManager;

  constructor(
    provider: DriveProvider,
    dataDir: string,
    logger: Logger,
    private readonly settings: SettingsStore,
    private readonly winfspMsiPath: string,
  ) {
    this.manager = new MountManager({
      dataDir,
      logger,
      provider,
      options: {
        appRoot: app.getAppPath(),
        resourcesPath: process.resourcesPath,
        winfspMsiPath,
        port: 0,
        volumeName: 'Siderale Drive',
      },
    });
  }

  async init(): Promise<void> {
    const info = await this.manager.init();
    this.rcloneVersion = info.rcloneVersion;
    this.driverInstalled = info.driverInstalled;
    this.driverVersion = info.driverVersion;
  }

  status(): DriveStatus {
    return this.manager.status();
  }

  mount(letter: string): Promise<DriveStatus> {
    const settings = this.settings.get();
    return this.manager.mount(letter, {
      cacheMaxBytes: settings.cacheMaxBytes,
      stagingMaxBytes: settings.stagingMaxBytes,
    });
  }

  unmount(): Promise<DriveStatus> {
    return this.manager.unmount();
  }

  async installDriver() {
    const result = await this.manager.installDriver();
    await this.manager.refreshDriver().catch(() => undefined);
    const status = this.manager.status();
    this.driverInstalled = status.driverInstalled;
    this.driverVersion = status.driverVersion;
    return result;
  }

  driverInfo(): { installed: boolean; version: string | null; rcloneVersion: string | null } {
    const status = this.manager.status();
    return {
      installed: status.driverInstalled,
      version: status.driverVersion,
      rcloneVersion: this.rcloneVersion,
    };
  }

  onStatusChange(listener: (status: DriveStatus) => void): () => void {
    return this.manager.onStatusChange(listener);
  }

  async dispose(): Promise<void> {
    await this.manager.dispose();
  }
}

export interface CreateRealBackendOptions {
  logger: Logger;
  settings: SettingsStore;
  dataDir: string;
  logsDir: string;
  cacheDir: string;
  broadcast: Broadcast;
  localTest: boolean;
  testMode: boolean;
  isPortable: boolean;
  /**
   * Test harness only: alternate directory containing the DPAPI-encrypted
   * `credentials.bin` to reuse (defaults to SIDERALE_CREDENTIALS_DIR, then
   * dataDir). The credentials are never copied nor logged.
   */
  credentialsDir?: string;
}

export async function createRealBackend(opts: CreateRealBackendOptions): Promise<RealBackend> {
  const winfspMsi = app.isPackaged
    ? path.join(process.resourcesPath, 'winfsp', 'winfsp-2.2.26323.msi')
    : path.join(app.getAppPath(), 'vendor', 'winfsp', 'winfsp-2.2.26323.msi');

  const bundledId = Number(typeof __SIDERALE_BUILD_API_ID__ !== 'undefined' ? __SIDERALE_BUILD_API_ID__ : '');
  const bundledHash = typeof __SIDERALE_BUILD_API_HASH__ !== 'undefined' ? __SIDERALE_BUILD_API_HASH__ : '';
  const bundled: Credentials | null =
    Number.isInteger(bundledId) && bundledId > 0 && /^[a-f0-9]{32}$/i.test(bundledHash)
      ? { apiId: bundledId, apiHash: bundledHash }
      : null;

  // Test-harness only: the DPAPI credentials file may live in the installed
  // app's data folder while index/staging/session live in a separate test dir.
  // Never copied and never logged; only the path is used.
  const credentialsDir = opts.credentialsDir ?? process.env.SIDERALE_CREDENTIALS_DIR;
  // Test-only: allow auth.signUp for the official test numbers. Enabled only
  // when the harness explicitly opts in (test DC + sign-up flags).
  const allowTestAccountSignUp = testAccountSignUpAllowed();
  // Test-only: force GramJS to the real test-DC endpoint (SIDERALE_TEST_DC_ID/_ADDRESS/_PORT).
  // `testServers` alone only rewrites WebSocket URLs, so this is required for TCP.
  const testDataCenter = testDataCenterFromEnv();
  if (process.env.SIDERALE_TELEGRAM_TEST_DC === '1' && !testDataCenter) {
    opts.logger.warn(
      'telegram',
      'SIDERALE_TELEGRAM_TEST_DC is set but SIDERALE_TEST_DC_ID/_ADDRESS/_PORT are malformed; keeping default DC discovery',
    );
  }

  void detectWinFsp;

  const backend = new RealBackend({
    logger: opts.logger,
    settings: opts.settings,
    dataDir: opts.dataDir,
    logsDir: opts.logsDir,
    cacheDir: opts.cacheDir,
    broadcast: opts.broadcast,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    isPortable: opts.isPortable,
    testMode: opts.testMode,
    localTest: opts.localTest,
    credentialsDir: credentialsDir && credentialsDir.trim().length > 0 ? credentialsDir : undefined,
    bundledCredentials: bundled,
    createTelegram: (hooks, resolveCredentials) =>
      createTelegramService({
        resolveCredentials,
        session: new DpapiSessionVault(opts.dataDir, opts.logger),
        dataDir: opts.dataDir,
        onAuthChange: hooks.onAuthChange,
        onLog: hooks.onLog,
        onFloodWait: hooks.onFloodWait,
        deviceName: opts.settings.get().deviceName,
        testMode: opts.testMode,
        allowTestAccountSignUp,
        testDataCenter: testDataCenter ?? undefined,
      }),
    createMount: (provider, dataDir, logger) => new MountAdapter(provider, dataDir, logger, opts.settings, winfspMsi),
  });
  await backend.init();
  return backend;
}
