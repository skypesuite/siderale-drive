// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import path from 'node:path';
import { IPC } from '../shared/ipc';
import type { Settings } from '../shared/types';
import type { Backend } from './services/backend';

type GetWindow = () => BrowserWindow | null;

function assertString(value: unknown, name: string, max = 4096): string {
  if (typeof value !== 'string' || value.length > max) throw new Error(`E_INVALID_ARGUMENT:${name}`);
  return value;
}

function assertStringArray(value: unknown, name: string, maxItems = 500): string[] {
  if (!Array.isArray(value) || value.length > maxItems || value.some((v) => typeof v !== 'string')) {
    throw new Error(`E_INVALID_ARGUMENT:${name}`);
  }
  return value as string[];
}

/** Validates a list of virtual paths coming from the renderer (drive.remove). */
function assertPathArray(value: unknown, name: string, maxItems = 1000): string[] {
  const list = assertStringArray(value, name, maxItems);
  for (const item of list) {
    if (item.length === 0 || item.length > 1024) throw new Error(`E_INVALID_ARGUMENT:${name}`);
  }
  return list;
}

export function registerIpc(backend: Backend, getWindow: GetWindow): void {
  const win = () => {
    const w = getWindow();
    if (!w || w.isDestroyed()) throw new Error('E_NO_WINDOW');
    return w;
  };

  ipcMain.handle(IPC.appInfo, () => backend.appInfo());
  ipcMain.handle(IPC.appOpenExternal, (_e, kind: unknown) => {
    const allowed = ['manual', 'license', 'telegramApi', 'projectPage', 'thirdParty'] as const;
    const k = assertString(kind, 'kind', 40);
    if (!allowed.includes(k as (typeof allowed)[number])) throw new Error('E_INVALID_ARGUMENT:kind');
    return backend.openExternal(k as (typeof allowed)[number]);
  });
  ipcMain.handle(IPC.appOpenDocs, (_e, kind: unknown) => {
    const allowed = ['manual', 'install', 'security'] as const;
    const k = assertString(kind, 'kind', 40);
    if (!allowed.includes(k as (typeof allowed)[number])) throw new Error('E_INVALID_ARGUMENT:kind');
    return backend.openDocs(k as (typeof allowed)[number]);
  });
  ipcMain.handle(IPC.appOpenDataDir, () => backend.openDataDir());
  ipcMain.handle(IPC.appOpenLogDir, () => backend.openLogDir());
  ipcMain.handle(IPC.appQuit, () => backend.quit());

  ipcMain.handle(IPC.windowMinimize, () => win().minimize());
  ipcMain.handle(IPC.windowToggleMax, () => {
    const w = win();
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
    return w.isMaximized();
  });
  ipcMain.handle(IPC.windowClose, () => win().close());
  ipcMain.handle(IPC.windowIsMaximized, () => win().isMaximized());

  ipcMain.handle(IPC.authState, () => backend.authState());
  ipcMain.handle(IPC.authStartQr, () => backend.startQr());
  ipcMain.handle(IPC.authCancel, () => backend.cancelAuth());
  ipcMain.handle(IPC.authPhone, (_e, phone: unknown) => backend.phone(assertString(phone, 'phone', 40)));
  ipcMain.handle(IPC.authCode, (_e, code: unknown) => backend.code(assertString(code, 'code', 20)));
  ipcMain.handle(IPC.authPassword, (_e, password: unknown) => backend.password(assertString(password, 'password', 512)));
  ipcMain.handle(IPC.authLogout, () => backend.logout());
  ipcMain.handle(IPC.authAccount, () => backend.account());

  ipcMain.handle(IPC.settingsGet, () => backend.settings());
  ipcMain.handle(IPC.settingsUpdate, (_e, patch: unknown) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('E_INVALID_ARGUMENT:patch');
    return backend.updateSettings(patch as Partial<Settings>);
  });
  ipcMain.handle(IPC.settingsReset, () => backend.resetSettings());

  ipcMain.handle(IPC.driveStatus, () => backend.driveStatus());
  ipcMain.handle(IPC.driveMount, () => backend.mount());
  ipcMain.handle(IPC.driveUnmount, () => backend.unmount());
  ipcMain.handle(IPC.driveInstallDriver, () => backend.installDriver());
  ipcMain.handle(IPC.driveOpenExplorer, () => backend.openExplorer());
  ipcMain.handle(IPC.driveSpace, () => backend.space());
  ipcMain.handle(IPC.driveList, (_e, p: unknown) => backend.list(p === undefined ? undefined : assertString(p, 'path', 1024)));
  ipcMain.handle(IPC.driveReveal, (_e, p: unknown) => backend.reveal(assertString(p, 'path', 1024)));
  // Permanent deletion: paths are relative virtual paths ("/file.txt", "/folder").
  ipcMain.handle(IPC.driveRemove, (_e, paths: unknown) => backend.remove(assertPathArray(paths, 'paths')));
  ipcMain.handle(IPC.driveDeletionState, () => backend.deletionState());

  ipcMain.handle(IPC.transfersList, () => backend.transfers());
  ipcMain.handle(IPC.transfersPause, (_e, id: unknown) => backend.pauseTransfer(assertString(id, 'id', 100)));
  ipcMain.handle(IPC.transfersResume, (_e, id: unknown) => backend.resumeTransfer(assertString(id, 'id', 100)));
  ipcMain.handle(IPC.transfersCancel, (_e, id: unknown) => backend.cancelTransfer(assertString(id, 'id', 100)));
  ipcMain.handle(IPC.transfersClear, () => backend.clearTransfers());
  ipcMain.handle(IPC.transfersDelete, (_e, id: unknown) => backend.deleteTransfer(assertString(id, 'id', 100)));

  ipcMain.handle(IPC.syncState, () => backend.syncState());
  ipcMain.handle(IPC.syncChannels, () => backend.syncChannels());
  ipcMain.handle(IPC.syncSelect, (_e, ids: unknown) => backend.selectSyncChannels(assertStringArray(ids, 'ids')));
  ipcMain.handle(IPC.syncRescan, () => backend.rescanSync());
  // On-demand "check for changes now": no arguments, typed result.
  ipcMain.handle(IPC.syncCheck, () => backend.checkForChanges());

  ipcMain.handle(IPC.logsList, (_e, filter: unknown) => {
    if (filter === undefined) return backend.logs();
    if (!filter || typeof filter !== 'object') throw new Error('E_INVALID_ARGUMENT:filter');
    const f = filter as { level?: unknown; search?: unknown };
    return backend.logs({
      level: typeof f.level === 'string' ? f.level.slice(0, 20) : undefined,
      search: typeof f.search === 'string' ? f.search.slice(0, 200) : undefined,
    });
  });
  ipcMain.handle(IPC.logsClear, () => backend.clearLogs());
  ipcMain.handle(IPC.logsClearAll, () => backend.clearLogsAndHistory());
  ipcMain.handle(IPC.logsExport, () => backend.exportLogs());

  ipcMain.handle(IPC.securityState, () => backend.securityState());
  ipcMain.handle(IPC.securityUnlock, (_e, pass: unknown) => backend.unlockVault(assertString(pass, 'passphrase', 512)));
  ipcMain.handle(IPC.securityEnable, (_e, pass: unknown) => backend.enableEncryption(assertString(pass, 'passphrase', 512)));
  ipcMain.handle(IPC.securityDisable, (_e, pass: unknown) => backend.disableEncryption(assertString(pass, 'passphrase', 512)));
  ipcMain.handle(IPC.securityExportRecovery, async (_e, passphraseRaw: unknown) => {
    const passphrase = passphraseRaw === undefined ? undefined : assertString(passphraseRaw, 'passphrase', 512);
    const parent = win();
    const info = await backend.appInfo();
    const italian = app.getLocale().toLowerCase().startsWith('it');
    const picked = await dialog.showSaveDialog(parent, {
      title: italian ? 'Salva la chiave di recupero' : 'Save the recovery key',
      defaultPath: path.join(app.getPath('downloads'), 'SideraleDrive-RecoveryKey.json'),
      buttonLabel: italian ? 'Salva offline' : 'Save offline',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
    if (picked.canceled || !picked.filePath) return null;
    const target = path.resolve(picked.filePath);
    const dataDir = path.resolve(info.dataDir);
    if (target === dataDir || target.startsWith(`${dataDir}${path.sep}`)) {
      await dialog.showMessageBox(parent, {
        type: 'error',
        title: italian ? 'Percorso non consentito' : 'Path not allowed',
        message: italian
          ? 'La chiave di recupero non può essere salvata nella cartella dati del programma. Scegli una chiavetta USB o un percorso personale.'
          : 'The recovery key cannot be saved inside the application data folder. Choose a USB drive or a personal path.',
      });
      return null;
    }
    if (await backend.hasLegacyRecovery()) {
      const choice = await dialog.showMessageBox(parent, {
        type: 'warning',
        title: italian ? 'Vecchia chiave di recupero trovata' : 'Old recovery key found',
        message: italian
          ? 'Nella cartella dati del programma c\'è ancora una vecchia chiave di recupero. Va conservata offline, mai sul PC: vuoi spostarla o cancellarla?'
          : 'An old recovery key is still in the application data folder. It must be kept offline, never on the PC: do you want to move or delete it?',
        detail: italian ? 'SideraleDrive-RecoveryKey.json' : 'SideraleDrive-RecoveryKey.json',
        buttons: italian ? ['Sposta…', 'Elimina', 'Mantieni'] : ['Move…', 'Delete', 'Keep'],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      });
      if (choice.response === 0) {
        const moveTo = await dialog.showSaveDialog(parent, {
          title: italian ? 'Sposta la vecchia chiave di recupero' : 'Move the old recovery key',
          defaultPath: path.join(app.getPath('downloads'), 'SideraleDrive-RecoveryKey-old.json'),
          buttonLabel: italian ? 'Sposta' : 'Move',
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (!moveTo.canceled && moveTo.filePath) await backend.moveLegacyRecoveryTo(moveTo.filePath);
      } else if (choice.response === 1) {
        await backend.deleteLegacyRecovery();
      }
    }
    return backend.exportRecoveryTo(target, passphrase);
  });
  ipcMain.handle(IPC.securityVerify, (_e, pass: unknown) => backend.verifyPassphrase(assertString(pass, 'passphrase', 512)));
  ipcMain.handle(IPC.securityFingerprint, () => backend.keyFingerprint());

  ipcMain.handle(IPC.credentialsState, () => backend.credentialsState());
  ipcMain.handle(IPC.credentialsSet, (_e, apiId: unknown, apiHash: unknown) => {
    const id = typeof apiId === 'number' ? apiId : Number.parseInt(String(apiId), 10);
    if (!Number.isFinite(id) || id <= 0) throw new Error('E_INVALID_ARGUMENT:apiId');
    const hash = assertString(apiHash, 'apiHash', 128);
    if (!/^[a-f0-9]{32}$/i.test(hash)) throw new Error('E_INVALID_ARGUMENT:apiHash');
    return backend.setCredentials(Math.floor(id), hash);
  });
  ipcMain.handle(IPC.credentialsClear, () => backend.clearCredentials());

  ipcMain.handle(IPC.onboardingGet, () => backend.onboarding());
  ipcMain.handle(IPC.onboardingComplete, (_e, encryptionEnabled: unknown) =>
    backend.completeOnboarding(Boolean(encryptionEnabled)),
  );
}
