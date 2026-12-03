// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * WinFsp detection and (consent-gated) installation for Siderale Drive.
 *
 * WinFsp is the kernel driver that lets rclone expose a real drive letter via
 * its FUSE-compatible layer. It is a separate, officially signed MSI that the
 * app bundles in vendor/winfsp and installs only after the user explicitly
 * consented in the UI.
 *
 * `installDriver()` is never called automatically: it is invoked by the app
 * *after* the consent dialog. It elevates through Windows PowerShell
 * `Start-Process ... -Verb RunAs`, so the user always sees the UAC prompt and
 * a "no" is reported back as `declined` (never retried in a loop).
 */
import fs from 'node:fs';
import path from 'node:path';
import { MountError, runCommand } from './common';

export interface WinFspInfo {
  installed: boolean;
  /** Driver version, e.g. "2.2.26323"; null when unknown. */
  version: string | null;
  /** Install root reported by the registry / inferred from the DLL location. */
  installDir: string | null;
  /** Path of winfsp-x64.dll when found. */
  dllPath: string | null;
  source: 'registry' | 'file' | null;
}

export interface WinFspDetectOptions {
  /** Extra DLL locations to probe (tests / unusual installs). */
  candidateDlls?: string[];
  /**
   * When false the standard WinFsp DLL locations are not probed, so detection
   * is fully controlled by `candidateDlls` (used by tests to build a
   * deterministic "not installed" environment on machines that do have
   * WinFsp). Defaults to true.
   */
  includeDefaultCandidates?: boolean;
  /** Registry keys to query, defaults to the well known WinFsp keys. */
  registryKeys?: string[];
  timeoutMs?: number;
}

export interface WinFspInstallResult {
  result: 'started' | 'declined' | 'failed' | 'already_installed';
  errorCode: string | null;
  driverVersion: string | null;
}

export interface WinFspInstallOptions {
  /** Explicit MSI path (wins over bundled locations). */
  msiPath?: string;
  /** Packaging root containing `winfsp/*.msi` (Electron resources dir). */
  resourcesPath?: string;
  /** Development checkout root containing `vendor/winfsp/*.msi`. */
  rootDir?: string;
  /** Detection before/after install; defaults to detectWinFsp. */
  detect?: () => Promise<WinFspInfo>;
  /** Override PowerShell executable (tests). */
  powershellPath?: string;
  /** Hard cap on the elevated installer (default 10 minutes). */
  timeoutMs?: number;
  /** Test hook: run a harmless command instead of the real elevated install. */
  commandOverride?: string;
}

const WINFSP_DEFAULT_KEYS = [
  'HKLM\\SOFTWARE\\WOW6432Node\\WinFsp',
  'HKLM\\SOFTWARE\\WinFsp',
];

const WINFSP_DLL_NAME = 'winfsp-x64.dll';
const WINFSP_MSI_PREFIX = 'winfsp';
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const DETECT_TIMEOUT_MS = 15 * 1000;

const MSI_EXIT_USER_CANCELLED = 1602;
const MSI_EXIT_SUCCESS_REBOOT_REQUIRED = 3010;
const MSI_EXIT_SUCCESS_REBOOT_REQUIRED_2 = 1641;

function defaultDllCandidates(extra?: string[]): string[] {
  const candidates: string[] = [];
  if (extra) candidates.push(...extra);
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
  candidates.push(path.join(programFilesX86, 'WinFsp', 'bin', WINFSP_DLL_NAME));
  candidates.push(path.join(programFiles, 'WinFsp', 'bin', WINFSP_DLL_NAME));
  const winfspRoot = process.env.WINFSP_ROOT;
  if (winfspRoot) candidates.push(path.join(winfspRoot, 'bin', WINFSP_DLL_NAME));
  return candidates;
}

function parseRegValue(output: string, valueName: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9_]+)\s+(REG_[A-Z_]+)\s+(.*)$/.exec(line);
    if (!match) continue;
    if ((match[1] ?? '').toLowerCase() !== valueName.toLowerCase()) continue;
    const value = (match[3] ?? '').trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

function normalizeVersion(value: string | null): string | null {
  if (!value) return null;
  const match = /(\d+(?:\.\d+){1,3})/.exec(value);
  return match?.[1] ?? null;
}

async function queryRegistryKey(
  key: string,
  timeoutMs: number,
): Promise<{ installDir: string | null; version: string | null } | null> {
  let output: string;
  try {
    const result = await runCommand('reg.exe', ['query', key], { timeoutMs });
    if (result.code !== 0) return null;
    output = result.stdout;
  } catch {
    return null;
  }
  if (output.trim().length === 0) return null;
  const installDir = parseRegValue(output, 'InstallDir');
  const version = parseRegValue(output, 'Version') ?? parseRegValue(output, 'ProductVersion');
  if (!installDir && !version) return null;
  return { installDir, version };
}

async function readDllVersion(dllPath: string, timeoutMs: number, powershellPath?: string): Promise<string | null> {
  const ps = powershellPath ?? 'powershell.exe';
  const quoted = dllPath.replace(/'/g, "''");
  try {
    const result = await runCommand(
      ps,
      ['-NoProfile', '-NonInteractive', '-Command', `(Get-Item -LiteralPath '${quoted}').VersionInfo.FileVersion`],
      { timeoutMs },
    );
    if (result.code !== 0) return null;
    return normalizeVersion(result.stdout.trim());
  } catch {
    return null;
  }
}

function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Standard WinFsp layout is <installDir>\bin\winfsp-x64.dll. */
function inferInstallDir(dllPath: string): string {
  const binDir = path.dirname(dllPath);
  return path.basename(binDir).toLowerCase() === 'bin' ? path.dirname(binDir) : binDir;
}

/**
 * Detects a WinFsp installation via the registry (authoritative) and, as a
 * fallback, the version information of winfsp-x64.dll.
 */
export async function detectWinFsp(options: WinFspDetectOptions = {}): Promise<WinFspInfo> {
  const timeoutMs = options.timeoutMs ?? DETECT_TIMEOUT_MS;
  const keys = options.registryKeys ?? WINFSP_DEFAULT_KEYS;
  const candidates =
    options.includeDefaultCandidates === false
      ? (options.candidateDlls ?? [])
      : defaultDllCandidates(options.candidateDlls);

  for (const key of keys) {
    const values = await queryRegistryKey(key, timeoutMs);
    if (!values) continue;
    const dllCandidates = values.installDir
      ? [path.join(values.installDir, 'bin', WINFSP_DLL_NAME), ...candidates]
      : candidates;
    let dllPath: string | null = null;
    for (const candidate of dllCandidates) {
      if (isFile(candidate)) {
        dllPath = candidate;
        break;
      }
    }
    let version = normalizeVersion(values.version);
    if (!version && dllPath) version = await readDllVersion(dllPath, timeoutMs);
    return {
      installed: true,
      version,
      installDir: values.installDir ?? (dllPath ? inferInstallDir(dllPath) : null),
      dllPath,
      source: 'registry',
    };
  }

  for (const candidate of candidates) {
    if (!isFile(candidate)) continue;
    const version = await readDllVersion(candidate, timeoutMs);
    return {
      installed: true,
      version,
      installDir: inferInstallDir(candidate),
      dllPath: candidate,
      source: 'file',
    };
  }

  return { installed: false, version: null, installDir: null, dllPath: null, source: null };
}

function listMsiCandidates(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.toLowerCase().startsWith(WINFSP_MSI_PREFIX) && name.toLowerCase().endsWith('.msi'))
      .map((name) => path.join(dir, name))
      .filter(isFile)
      .sort();
  } catch {
    return [];
  }
}

function packageRoots(options: WinFspInstallOptions): string[] {
  const roots: string[] = [];
  if (options.rootDir) roots.push(options.rootDir);
  if (process.env.SIDERALE_APP_ROOT) roots.push(process.env.SIDERALE_APP_ROOT);
  if (options.resourcesPath) roots.push(options.resourcesPath);
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (typeof resources === 'string' && resources.length > 0) roots.push(resources);
  try {
    const dirname = typeof __dirname === 'string' ? __dirname : '';
    if (dirname.length > 0) {
      roots.push(path.resolve(dirname, '..', '..'));
      path.dirname('');
    }
  } catch {
    /* ignore: ESM bundles have no __dirname */
  }
  roots.push(process.cwd());
  return roots;
}

/** Locates the bundled WinFsp MSI (packaged resources, dev vendor dir or env). */
export function locateWinFspMsi(options: WinFspInstallOptions = {}): string | null {
  const explicit = options.msiPath ?? process.env.SIDERALE_WINFSP_MSI;
  if (explicit && explicit.trim().length > 0) {
    const candidate = path.resolve(explicit.trim());
    return isFile(candidate) ? candidate : null;
  }
  const searchDirs: string[] = [];
  for (const root of packageRoots(options)) {
    searchDirs.push(path.join(root, 'winfsp'));
    searchDirs.push(path.join(root, 'vendor', 'winfsp'));
  }
  const candidates: string[] = [];
  for (const dir of searchDirs) candidates.push(...listMsiCandidates(dir));
  if (candidates.length === 0) return null;
  // Prefer the exact bundled driver version when several MSIs are present.
  const preferred = candidates.find((candidate) => candidate.includes('2.2.26323'));
  return preferred ?? candidates[0] ?? null;
}

/**
 * Builds the elevated PowerShell command used to run the MSI.
 *
 * Deliberately no -ExecutionPolicy and no generated script file: only a single
 * `Start-Process ... -Verb RunAs -Wait` invocation, so Windows shows its own
 * UAC consent prompt. `-PassThru` lets us propagate the msiexec exit code.
 */
export function buildInstallCommand(msiPath: string): string {
  if (!msiPath || msiPath.trim().length === 0) {
    throw new MountError('E_MSI_MISSING', 'WinFsp MSI path is empty');
  }
  if (/[\0\r\n]/.test(msiPath)) {
    throw new MountError('E_INVALID_MSI', 'WinFsp MSI path contains control characters');
  }
  const escaped = msiPath.replace(/'/g, "''");
  return (
    `$p = Start-Process msiexec.exe -ArgumentList '/i "${escaped}" /qn /norestart' ` +
    '-Verb RunAs -Wait -PassThru; ' +
    'if ($null -eq $p) { exit 1 } else { exit $p.ExitCode }'
  );
}

function describePowerShellFailure(stderr: string, stdout: string, code: number | null): { declined: boolean; detail: string } {
  const text = `${stderr}\n${stdout}`.toLowerCase();
  const declined =
    text.includes('canceled by the user') ||
    text.includes('cancelled by the user') ||
    text.includes('operation was canceled') ||
    text.includes('error 1223') ||
    text.includes('uac') ||
    code === MSI_EXIT_USER_CANCELLED;
  const detail = `${stderr}\n${stdout}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(-3)
    .join(' | ')
    .slice(0, 500);
  return { declined, detail };
}

/**
 * Installs the bundled WinFsp MSI with an explicit UAC prompt.
 *
 * MUST only be called after the user consented in the Siderale UI. Returns
 * `declined` when the user rejects the UAC prompt or cancels the installer.
 */
export async function installDriver(options: WinFspInstallOptions = {}): Promise<WinFspInstallResult> {
  const detect = options.detect ?? (() => detectWinFsp()) as () => Promise<WinFspInfo>;
  const before = await detect();
  if (before.installed) {
    return { result: 'already_installed', errorCode: null, driverVersion: before.version };
  }

  const msiPath = locateWinFspMsi(options);
  if (!msiPath) {
    return { result: 'failed', errorCode: 'E_MSI_MISSING', driverVersion: null };
  }

  let command: string;
  try {
    command = options.commandOverride ?? buildInstallCommand(msiPath);
  } catch (error) {
    const mountError = error instanceof MountError ? error : new MountError('E_INVALID_MSI', 'Invalid WinFsp MSI path');
    return { result: 'failed', errorCode: mountError.code, driverVersion: null };
  }

  const powershell = options.powershellPath ?? 'powershell.exe';
  let code: number | null = null;
  let stderr = '';
  let stdout = '';
  try {
    const result = await runCommand(
      powershell,
      ['-NoProfile', '-NonInteractive', '-Command', command],
      { timeoutMs: options.timeoutMs ?? INSTALL_TIMEOUT_MS },
    );
    code = result.code;
    stderr = result.stderr;
    stdout = result.stdout;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { result: 'failed', errorCode: 'E_POWERSHELL_FAILED', driverVersion: null };
  }

  const failure = describePowerShellFailure(stderr, stdout, code);
  if (failure.declined || code === MSI_EXIT_USER_CANCELLED) {
    return { result: 'declined', errorCode: 'E_UAC_DECLINED', driverVersion: null };
  }

  const after = await detect();
  if (after.installed) {
    return { result: 'started', errorCode: null, driverVersion: after.version };
  }

  if (code === MSI_EXIT_SUCCESS_REBOOT_REQUIRED || code === MSI_EXIT_SUCCESS_REBOOT_REQUIRED_2) {
    // The driver is registered but needs a reboot before it becomes active.
    return { result: 'started', errorCode: null, driverVersion: before.version };
  }

  const errorCode =
    code === 0
      ? 'E_DRIVER_NOT_DETECTED'
      : typeof code === 'number'
        ? `E_INSTALL_${code}`
        : 'E_INSTALL_FAILED';
  return { result: 'failed', errorCode, driverVersion: null };
}
