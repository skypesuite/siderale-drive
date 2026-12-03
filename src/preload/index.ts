// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type SideraleApi } from '../shared/ipc';
import type { EventMap, EventName } from '../shared/types';

const EVENT_NAMES: EventName[] = [
  'auth',
  'drive',
  'space',
  'transfers',
  'logs',
  'sync',
  'settings',
  'toast',
];

const testMode = process.argv.some((arg) => arg === '--siderale-test-mode');

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>;
}

const api: SideraleApi = {
  app: {
    info: () => invoke(IPC.appInfo),
    openExternal: (kind) => invoke(IPC.appOpenExternal, kind),
    openDocs: (kind) => invoke(IPC.appOpenDocs, kind),
    openDataDir: () => invoke(IPC.appOpenDataDir),
    openLogDir: () => invoke(IPC.appOpenLogDir),
    quit: () => invoke(IPC.appQuit),
  },
  window: {
    minimize: () => invoke(IPC.windowMinimize),
    toggleMaximize: () => invoke(IPC.windowToggleMax),
    close: () => invoke(IPC.windowClose),
    isMaximized: () => invoke(IPC.windowIsMaximized),
  },
  auth: {
    state: () => invoke(IPC.authState),
    startQr: () => invoke(IPC.authStartQr),
    cancel: () => invoke(IPC.authCancel),
    phone: (phone) => invoke(IPC.authPhone, phone),
    code: (code) => invoke(IPC.authCode, code),
    password: (password) => invoke(IPC.authPassword, password),
    logout: () => invoke(IPC.authLogout),
    account: () => invoke(IPC.authAccount),
  },
  settings: {
    get: () => invoke(IPC.settingsGet),
    update: (patch) => invoke(IPC.settingsUpdate, patch),
    reset: () => invoke(IPC.settingsReset),
  },
  drive: {
    status: () => invoke(IPC.driveStatus),
    mount: () => invoke(IPC.driveMount),
    unmount: () => invoke(IPC.driveUnmount),
    installDriver: () => invoke(IPC.driveInstallDriver),
    openExplorer: () => invoke(IPC.driveOpenExplorer),
    space: () => invoke(IPC.driveSpace),
    list: (path) => invoke(IPC.driveList, path),
    reveal: (path) => invoke(IPC.driveReveal, path),
    remove: (paths) => invoke(IPC.driveRemove, paths),
    deletionState: () => invoke(IPC.driveDeletionState),
  },
  transfers: {
    list: () => invoke(IPC.transfersList),
    pause: (id) => invoke(IPC.transfersPause, id),
    resume: (id) => invoke(IPC.transfersResume, id),
    cancel: (id) => invoke(IPC.transfersCancel, id),
    clearCompleted: () => invoke(IPC.transfersClear),
    delete: (id) => invoke(IPC.transfersDelete, id),
  },
  sync: {
    state: () => invoke(IPC.syncState),
    channels: () => invoke(IPC.syncChannels),
    select: (ids) => invoke(IPC.syncSelect, ids),
    rescan: () => invoke(IPC.syncRescan),
    check: () => invoke(IPC.syncCheck),
  },
  logs: {
    list: (filter) => invoke(IPC.logsList, filter),
    clear: () => invoke(IPC.logsClear),
    clearAll: () => invoke(IPC.logsClearAll),
    export: () => invoke(IPC.logsExport),
  },
  security: {
    state: () => invoke(IPC.securityState),
    unlock: (passphrase) => invoke(IPC.securityUnlock, passphrase),
    enable: (passphrase) => invoke(IPC.securityEnable, passphrase),
    disable: (passphrase) => invoke(IPC.securityDisable, passphrase),
    exportRecovery: (passphrase?: string) => invoke(IPC.securityExportRecovery, passphrase),
    verify: (passphrase) => invoke(IPC.securityVerify, passphrase),
    fingerprint: () => invoke(IPC.securityFingerprint),
  },
  credentials: {
    state: () => invoke(IPC.credentialsState),
    set: (apiId, apiHash) => invoke(IPC.credentialsSet, apiId, apiHash),
    clear: () => invoke(IPC.credentialsClear),
  },
  onboarding: {
    get: () => invoke(IPC.onboardingGet),
    complete: (encryptionEnabled) => invoke(IPC.onboardingComplete, encryptionEnabled),
  },
  on<K extends EventName>(event: K, listener: (payload: EventMap[K]) => void): () => void {
    if (!EVENT_NAMES.includes(event)) {
      throw new Error(`Unknown event: ${String(event)}`);
    }
    const handler = (_e: Electron.IpcRendererEvent, payload: EventMap[K]) => listener(payload);
    ipcRenderer.on(`event:${event}`, handler);
    return () => ipcRenderer.removeListener(`event:${event}`, handler);
  },
  testMode,
};

contextBridge.exposeInMainWorld('siderale', api);
