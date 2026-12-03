// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { app, BrowserWindow, Menu, nativeImage, shell, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IPC } from '../shared/ipc';
import type { EventMap, EventName, Settings } from '../shared/types';
import { registerIpc } from './ipc';
import type { Backend, Broadcast } from './services/backend';
import { appDataDir, Logger } from './services/logger';
import { MockBackend } from './services/mock-backend';
import { createRealBackend } from './services/real-backend-factory';
import { SettingsStore } from './services/settings';
import { isAllowedExternalUrl, redactUrlForLog } from './security/external-links';

const DEMO = process.argv.includes('--demo');
const DEMO_LOGIN = process.argv.includes('--demo-login');
const LOCAL_TEST = process.argv.includes('--local-test') || process.env.SIDERALE_LOCAL_TEST === '1';
const TEST_MODE = process.env.SIDERALE_TEST === '1' || process.argv.includes('--siderale-test-mode');
const SHOTS_DIR = process.env.SIDERALE_SHOTS_DIR ?? null;
const DRIVE_SELFTEST = process.argv.includes('--drive-selftest');
const TELEGRAM_DC_HARNESS = process.argv.includes('--telegram-dc-harness');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let backend: Backend | null = null;
let logger: Logger | null = null;
let settingsStore: SettingsStore | null = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.setName('Siderale Drive');
if (process.platform === 'win32') app.setAppUserModelId('dev.siderale.drive');
app.setAppLogsPath();

function resolveDataDir(): string {
  if (process.env.SIDERALE_DATA_DIR) return process.env.SIDERALE_DATA_DIR;
  if (process.env.PORTABLE_EXECUTABLE_DIR) return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'SideraleDriveData');
  return app.getPath('userData');
}

const dataDir = resolveDataDir();
// The real-Telegram test harness must keep Electron's real userData directory
// so that safeStorage can use the same OS crypt key as the installed app; only
// the backend data (index, session, logs) is redirected to SIDERALE_DATA_DIR.
if (!TELEGRAM_DC_HARNESS) {
  app.setPath('userData', dataDir);
}
const logsDir = path.join(dataDir, 'logs');
const cacheDir = path.join(dataDir, 'cache');
fs.mkdirSync(logsDir, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });

function broadcast<K extends EventName>(event: K, payload: EventMap[K]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(`event:${event}`, payload);
  }
}

function resolveLanguage(settings: Settings): 'it' | 'en' {
  if (settings.language === 'it' || settings.language === 'en') return settings.language;
  return app.getSystemLocale().toLowerCase().startsWith('it') ? 'it' : 'en';
}

function trayStrings(lang: 'it' | 'en') {
  return lang === 'it'
    ? { open: 'Apri Siderale Drive', drive: 'Apri unità', mount: 'Monta unità', unmount: 'Smonta unità', quit: 'Esci' }
    : { open: 'Open Siderale Drive', drive: 'Open drive', mount: 'Mount drive', unmount: 'Unmount drive', quit: 'Quit' };
}

function updateTray(): void {
  if (!tray || !settingsStore) return;
  const lang = resolveLanguage(settingsStore.get());
  const s = trayStrings(lang);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: s.open, click: () => showWindow() },
      { label: s.drive, click: () => void openDrive() },
      { type: 'separator' },
      { label: s.mount, click: () => void backend?.mount() },
      { label: s.unmount, click: () => void backend?.unmount() },
      { type: 'separator' },
      { label: s.quit, click: () => quitApp() },
    ]),
  );
}

async function openDrive(): Promise<void> {
  const status = backend?.driveStatus();
  if (status?.mounted && status.letter) {
    await shell.openPath(`${status.letter}:\\`);
  } else {
    showWindow();
  }
}

function createTray(): void {
  const iconPath = path.join(__dirname, '..', 'renderer', 'tray.png');
  const fallback = path.join(process.resourcesPath ?? '', 'brand', 'tray.png');
  const usePath = fs.existsSync(iconPath) ? iconPath : fs.existsSync(fallback) ? fallback : null;
  if (!usePath) {
    logger?.warn('tray', 'Tray icon not found, tray disabled');
    return;
  }
  try {
    tray = new Tray(nativeImage.createFromPath(usePath).resize({ width: 16, height: 16 }));
    tray.setToolTip('Siderale Drive');
    tray.on('click', () => showWindow());
    updateTray();
  } catch (error) {
    logger?.error('tray', 'Failed to create tray', error);
  }
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

function createWindow(): void {
  const preload = path.join(__dirname, '..', 'preload', 'index.cjs');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#070B14',
    title: 'Siderale Drive',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#070B14', symbolColor: '#B8ECFF', height: 40 },
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false,
      additionalArguments: TEST_MODE ? ['--siderale-test-mode'] : [],
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    if (SHOTS_DIR) void runScreenshotSession();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && settingsStore?.get().minimizeToTray && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Only the strict external-link allowlist may be opened in the system
    // browser; blocked URLs are logged redacted (no query/token leak).
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    } else {
      logger?.warn('security', `Blocked window.open URL: ${redactUrlForLog(url)}`);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  const indexHtml = path.join(__dirname, '..', 'renderer', 'index.html');
  if (TEST_MODE) {
    mainWindow.webContents.on('console-message', (_e, level, message) => {
      logger?.info('renderer', `console(${level}): ${message}`);
    });
  }
  void mainWindow.loadFile(indexHtml);
}

function quitApp(): void {
  isQuitting = true;
  void (async () => {
    try {
      await backend?.dispose();
    } catch (error) {
      logger?.error('app', 'Error during shutdown', error);
    }
    tray?.destroy();
    logger?.close();
    app.quit();
  })();
}

function applyAutoStart(settings: Settings): void {
  try {
    app.setLoginItemSettings({
      openAtLogin: settings.startWithWindows,
      path: process.execPath,
      args: process.env.PORTABLE_EXECUTABLE_DIR ? ['--portable-start'] : [],
    });
  } catch (error) {
    logger?.warn('app', `Unable to update auto-start: ${String(error)}`);
  }
}

async function runScreenshotSession(): Promise<void> {
  const outDir = SHOTS_DIR as string;
  fs.mkdirSync(outDir, { recursive: true });
  const win = mainWindow;
  if (!win) return;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await wait(1500);
  const capture = async (name: string) => {
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}.png`), image.toPNG());
    logger?.info('shots', `captured ${name}`);
  };

  if (DEMO_LOGIN || !DEMO) {
    await capture('login');
    app.quit();
    return;
  }

  const routes = ['drive', 'transfers', 'sync', 'settings', 'logs', 'about'];
  for (const lang of ['it', 'en'] as const) {
    await settingsStore?.update({ language: lang });
    broadcast('settings', settingsStore!.get());
    await wait(400);
    for (const route of routes) {
      await win.webContents.executeJavaScript(`window.location.hash = '#/${route}'`);
      await wait(700);
      await capture(`${lang}-${route}`);
    }
  }
  app.quit();
}

async function bootstrap(): Promise<void> {
  logger = new Logger(logsDir);
  settingsStore = new SettingsStore(dataDir);
  const settings = settingsStore.get();
  if (TELEGRAM_DC_HARNESS) {
    logger.info('app', 'Telegram test-DC harness starting (test servers only)');
    const outFile = process.env.SIDERALE_DC_OUT ?? path.join(dataDir, 'telegram-dc-test.json');
    const phone = process.env.SIDERALE_DC_PHONE ?? '9996621234';
    const code = process.env.SIDERALE_DC_CODE ?? '22222';
    const createTestBackend = () =>
      createRealBackend({
        logger: logger!,
        settings: settingsStore!,
        dataDir,
        logsDir,
        cacheDir,
        broadcast,
        localTest: false,
        testMode: true,
        isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
        credentialsDir: process.env.SIDERALE_CREDENTIALS_DIR,
      });
    const { runTelegramDcHarness } = await import('./dev/telegram-dc-harness');
    const result = await runTelegramDcHarness({
      createBackend: createTestBackend,
      logger: logger!,
      outFile,
      phone,
      code,
      password: process.env.SIDERALE_DC_PASSWORD,
      dropConnection: async (b) => {
        await b.debugSimulateNetworkDrop?.();
      },
    });
    logger.info('dc-harness', result.ok ? 'Real Telegram test-DC harness PASSED' : 'Real Telegram test-DC harness FAILED');
    app.exit(result.ok ? 0 : 1);
    return;
  }
  if (settings.startWithWindows) applyAutoStart(settings);
  settingsStore.onChange((next) => {
    applyAutoStart(next);
    updateTray();
    broadcast('settings', next);
  });

  logger.info('app', `Siderale Drive ${app.getVersion()} starting (demo=${DEMO || DEMO_LOGIN}, localTest=${LOCAL_TEST})`);
  logger.info('app', `Data directory: ${dataDir}`);

  if (DEMO || DEMO_LOGIN) {
    backend = new MockBackend({
      logger,
      settings: settingsStore,
      dataDir,
      logsDir,
      cacheDir,
      broadcast,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
      isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
      demo: DEMO ? 'app' : 'login',
      testMode: TEST_MODE,
      systemLanguage: app.getSystemLocale().toLowerCase().startsWith('it') ? 'it' : 'en',
    });
    await backend.init();
  } else {
    backend = await createRealBackend({
      logger,
      settings: settingsStore,
      dataDir,
      logsDir,
      cacheDir,
      broadcast,
      localTest: LOCAL_TEST,
      testMode: TEST_MODE,
      isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
    });
  }
  registerIpc(backend, () => mainWindow);

  if (TEST_MODE && process.env.SIDERALE_TEST_DROP_AFTER_MS) {
    const delay = Number.parseInt(process.env.SIDERALE_TEST_DROP_AFTER_MS, 10);
    if (Number.isFinite(delay) && delay > 0) {
      setTimeout(() => {
        logger?.info('app', `Test hook: simulating a network drop after ${delay} ms`);
        void backend?.debugSimulateNetworkDrop?.().catch((error) => logger?.warn('app', `Test network drop failed: ${String(error)}`));
      }, delay);
    }
  }

  if (process.platform === 'win32') Menu.setApplicationMenu(null);
  createWindow();
  if (!TEST_MODE && !SHOTS_DIR) createTray();

  if (DRIVE_SELFTEST) {
    if (!LOCAL_TEST) {
      logger.error('selftest', '--drive-selftest requires --local-test (never mount a real account for tests)');
      app.exit(2);
      return;
    }
    const outFile = process.env.SIDERALE_SELFTEST_OUT ?? path.join(dataDir, 'drive-selftest.json');
    setTimeout(() => {
      void (async () => {
        const { runDriveSelfTest } = await import('./dev/selftest');
        const result = await runDriveSelfTest(backend!, logger!, outFile);
        try {
          await backend?.dispose();
        } catch {
          /* ignore */
        }
        app.exit(result.ok ? 0 : 1);
      })();
    }, 1500);
  }
}

app.on('second-instance', () => showWindow());
app.on('before-quit', () => {
  isQuitting = true;
});
app.on('will-quit', () => {
  tray?.destroy();
  logger?.close();
});
app.on('window-all-closed', () => {
  if (!tray) app.quit();
});

void app.whenReady().then(bootstrap).catch((error) => {
  try {
    fs.appendFileSync(path.join(logsDir, 'crash.log'), `${new Date().toISOString()} ${String((error as Error)?.stack ?? error)}\n`);
  } catch {
    /* ignore */
  }
  // eslint-disable-next-line no-console
  console.error('Fatal startup error', error);
  app.quit();
});
