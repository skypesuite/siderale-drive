// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * WinFsp detection / consent-gated install tests.
 *
 * The installation itself is NEVER executed by this suite (it needs an
 * elevated UAC prompt). We test detection, locating the bundled MSI, the exact
 * PowerShell command shape, and the install result mapping through the
 * `commandOverride` test hook.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadMountModule, tempDir } from './helpers.mjs';

let mount;

test.before(async () => {
  mount = await loadMountModule();
});

test('detectWinFsp reports a structured installation state', async () => {
  const info = await mount.detectWinFsp();
  assert.equal(typeof info.installed, 'boolean');
  assert.ok(info.version === null || /^\d+\.\d+\.\d+$/.test(info.version), `version must be a plain numeric version, got ${String(info.version)}`);
  assert.ok(info.source === null || info.source === 'registry' || info.source === 'file');
  if (info.installed) {
    assert.ok(info.version, 'installed WinFsp should report a version');
    assert.ok(!/[\uFFFD�]/.test(info.version), 'version string must not be garbled');
    assert.ok(info.installDir, 'installed WinFsp reports an install directory');
  } else {
    assert.equal(info.version, null);
    assert.equal(info.source, null);
    assert.equal(info.installDir, null);
    assert.equal(info.dllPath, null);
  }
});

test('detectWinFsp version matches the installed winfsp-x64.dll file version', async (t) => {
  const info = await mount.detectWinFsp();
  if (!info.installed) return t.skip('WinFsp is not installed on this machine');
  assert.ok(info.dllPath, 'detection reports the DLL path');
  assert.ok(fs.existsSync(info.dllPath), `detected DLL exists: ${info.dllPath}`);
  const quoted = info.dllPath.replace(/'/g, "''");
  const result = await mount.runCommand(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${quoted}').VersionInfo.FileVersion`],
    { timeoutMs: 20000 },
  );
  assert.equal(result.code, 0, `PowerShell file version read failed: ${result.stderr}`);
  const rawVersion = result.stdout.trim();
  const rawPrefix = /(\d+\.\d+\.\d+)/.exec(rawVersion)?.[1] ?? null;
  assert.ok(rawPrefix, `raw DLL file version looks numeric: ${rawVersion}`);
  // The PE FileVersion may carry a build/git suffix (e.g. "2.2.26323.ada6de1");
  // detectWinFsp must normalise it to the clean numeric driver version.
  assert.equal(info.version, rawPrefix);
});

test('detectWinFsp returns "not installed" when candidates and registry are isolated', async () => {
  const info = await mount.detectWinFsp({
    registryKeys: ['HKLM\\SOFTWARE\\SideraleDrive-Missing-WinFsp-Key'],
    candidateDlls: [path.join(tempDir('winfsp-missing'), 'winfsp-x64.dll')],
    includeDefaultCandidates: false,
  });
  assert.equal(info.installed, false);
  assert.equal(info.version, null);
  assert.equal(info.dllPath, null);
  assert.equal(info.installDir, null);
  assert.equal(info.source, null);
});

test('detectWinFsp falls back to the winfsp-x64.dll file check', async () => {
  const directory = tempDir('winfsp-fake');
  const dll = path.join(directory, 'winfsp-x64.dll');
  fs.writeFileSync(dll, 'not a real DLL');
  const info = await mount.detectWinFsp({
    registryKeys: ['HKLM\\SOFTWARE\\SideraleDrive-Missing-WinFsp-Key'],
    candidateDlls: [dll],
    includeDefaultCandidates: false,
  });
  assert.equal(info.installed, true);
  assert.equal(info.source, 'file');
  assert.equal(info.dllPath, dll);
  assert.equal(info.installDir, directory);
});

test('locateWinFspMsi finds the bundled, signed installer', async () => {
  const msi = mount.locateWinFspMsi();
  assert.ok(msi, 'bundled WinFsp MSI was located');
  assert.ok(fs.existsSync(msi), `MSI exists: ${msi}`);
  assert.match(path.basename(msi).toLowerCase(), /^winfsp.*\.msi$/);
  assert.ok(fs.statSync(msi).size > 1024 * 1024, 'MSI looks like the real installer');
  assert.ok(msi.toLowerCase().includes('winfsp-2.2.26323'), `expected the pinned driver version, got ${msi}`);
});

test('buildInstallCommand uses Start-Process -Verb RunAs without ExecutionPolicy hacks', () => {
  const command = mount.buildInstallCommand('C:\\Program Files (x86)\\WinFsp\\winfsp.msi');
  assert.match(command, /Start-Process msiexec\.exe/);
  assert.match(command, /-ArgumentList '\/i "C:\\Program Files \(x86\)\\WinFsp\\winfsp\.msi" \/qn \/norestart'/);
  assert.match(command, /-Verb RunAs/);
  assert.match(command, /-Wait/);
  assert.match(command, /-PassThru/);
  assert.match(command, /exit \$p\.ExitCode/);
  assert.ok(!command.includes('-ExecutionPolicy'), 'must not bypass the PowerShell execution policy');
});

test('buildInstallCommand escapes embedded single quotes and rejects control characters', () => {
  const command = mount.buildInstallCommand("C:\\Temp\\quote's\\winfsp.msi");
  assert.match(command, /quote''s/);
  assert.throws(() => mount.buildInstallCommand('C:\\Temp\\bad\nwinfsp.msi'), /control/i);
  assert.throws(() => mount.buildInstallCommand(''), /empty/i);
});

test('installDriver reports already_installed without launching anything', async () => {
  let detectCalls = 0;
  const result = await mount.installDriver({
    detect: async () => {
      detectCalls += 1;
      return { installed: true, version: '2.2.26323', installDir: 'C:\\Program Files (x86)\\WinFsp', dllPath: null, source: 'registry' };
    },
    // Would fail the assertion if it ever ran.
    commandOverride: 'exit 1',
  });
  assert.equal(detectCalls, 1);
  assert.deepEqual(result, { result: 'already_installed', errorCode: null, driverVersion: '2.2.26323' });
});

test('installDriver reports a missing bundled MSI as a structured failure', async () => {
  const result = await mount.installDriver({
    detect: async () => ({ installed: false, version: null, installDir: null, dllPath: null, source: null }),
    msiPath: path.join(tempDir('winfsp-no-msi'), 'nope.msi'),
  });
  assert.deepEqual(result, { result: 'failed', errorCode: 'E_MSI_MISSING', driverVersion: null });
});

test('installDriver maps a cancelled UAC prompt to declined', async () => {
  const result = await mount.installDriver({
    detect: async () => ({ installed: false, version: null, installDir: null, dllPath: null, source: null }),
    // msiexec 1602 = user cancelled the installation (also produced by UAC decline).
    commandOverride: 'exit 1602',
  });
  assert.deepEqual(result, { result: 'declined', errorCode: 'E_UAC_DECLINED', driverVersion: null });
});

test('installDriver maps a PowerShell UAC cancellation message to declined', async () => {
  const result = await mount.installDriver({
    detect: async () => ({ installed: false, version: null, installDir: null, dllPath: null, source: null }),
    // The default powershell.exe is used; it writes the same message Windows
    // produces when the user declines the Start-Process -Verb RunAs prompt.
    commandOverride:
      "[Console]::Error.WriteLine('Start-Process : This command cannot be run due to the error: The operation was canceled by the user.'); exit 1",
  });
  assert.deepEqual(result, { result: 'declined', errorCode: 'E_UAC_DECLINED', driverVersion: null });
});

test('installDriver reports a failed install with the msiexec exit code', async () => {
  const result = await mount.installDriver({
    detect: async () => ({ installed: false, version: null, installDir: null, dllPath: null, source: null }),
    commandOverride: 'exit 1603',
  });
  assert.deepEqual(result, { result: 'failed', errorCode: 'E_INSTALL_1603', driverVersion: null });
});

test('installDriver reports E_DRIVER_NOT_DETECTED when the MSI exits 0 but nothing appears', async () => {
  const result = await mount.installDriver({
    detect: async () => ({ installed: false, version: null, installDir: null, dllPath: null, source: null }),
    commandOverride: 'exit 0',
  });
  assert.deepEqual(result, { result: 'failed', errorCode: 'E_DRIVER_NOT_DETECTED', driverVersion: null });
});
