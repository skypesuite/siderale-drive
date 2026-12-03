# Siderale Drive - Windows mount architecture

How the private Telegram storage engine is exposed as a real Windows drive
letter (`S:\`), and what is (and is not) testable without the WinFsp driver.

Status (1.0.2): implemented and covered by the mount suites. 1.0.1 fixes that
touch this area: the real Telegram store is attached to the drive after
login/restore/reconnect (so WebDAV reads/writes reach the account, not the
mock), every failed mount/command is logged and surfaced with a translated
error + hint, and the generated test folder (`dist/tests`) is excluded from the
installer and portable builds. 1.0.2 adds **WebDAV request diagnostics**
(method, canonical path, HTTP status and duration for every request; server
errors log the stable code and error, never token/bodies/payloads) and the
Telegram `getFile` range fixes that make WebDAV `Range` reads actually usable
for cold thumbnails/streaming; the Drive page also refreshes in real time from
backend `drive`/`space` events. Full-drive verification (real WinFsp + rclone +
WebDAV chain with a simulated Telegram store) is in
`node scripts/drive-selftest.mjs`; 1.0.2 evidence is in `CHANGELOG.md` and
`artifacts/` (mount suites, `ui-verify-102.json`, real-account streaming tests).

## 1. Data flow

```
 Renderer / IPC / Tray
        │
        ▼
 MountManager                      src/main/mount/mount-manager.ts
        │  owns lifecycle, status, tokens, errors
        ├──────────────► WebDavServer            src/main/mount/webdav-server.ts
        │                  node:http, 127.0.0.1:<random port>, /<token>/...
        │                        │  translates WebDAV ↔ DriveProvider
        │                        ▼
        │                  DriveProvider           src/main/mount/provider.ts
        │                  (Siderale storage engine: Telegram channels, index, crypto)
        │
        └──────────────► rclone.exe mount        src/main/mount/rclone.ts
                           vendor/rclone/rclone.exe v1.76.0 (MIT)
                           type=webdav remote "siderale:" → http://127.0.0.1:<port>/<token>/
                                    │  VFS cache (full mode)
                                    ▼
                           WinFsp 2.2.26323 (signed kernel driver, installed with consent)
                                    │
                                    ▼
                                 S:\  (Explorer, every Win32 app)
```

No Telegram code runs in this subsystem: the mount only talks to the
`DriveProvider` contract. `provider.ts` is the frozen interface; everything else
lives under `src/main/mount/`.

| File | Responsibility |
| --- | --- |
| `provider.ts` | Contract between WebDAV and storage engine (do not modify). |
| `common.ts` | Logger interface, `MountError`, drive-letter and size helpers, `runCommand`. |
| `webdav-server.ts` | Loopback WebDAV server exposing the provider to rclone. |
| `rclone.ts` | Locate/verify rclone, obscure token, isolated config, mount/stop process. |
| `winfsp.ts` | Detect the driver, locate the MSI, elevated install after consent. |
| `mount-manager.ts` | Orchestrator used by the Electron main process. |
| `index.ts` | Public re-exports for `src/main/index.ts` / `src/main/ipc.ts`. |

## 2. Security model

The WebDAV endpoint is the only local network surface in the mount pipeline.

- **Loopback only.** The server binds `127.0.0.1` (a non-loopback `host` is
  rejected at construction). `Host` headers and absolute-form request targets
  must resolve to a loopback name; anything else gets `400`.
- **Capability token in the URL path.** A random 256-bit `base64url` token is
  generated per server start and **rotated on every mount and every unmount**.
  Requests must be `http://127.0.0.1:<port>/<token>/<path>`. Comparison is
  constant-time (SHA-256 + `timingSafeEqual`).
- **Optional Basic auth.** `siderale:<token>` is accepted as an alternative to
  the URL-prefix token (rclone sends it because the config sets
  `user`/`pass`). Wrong passwords are still `401`.
- **No token in logs.** The token is stripped before request logging; the
  manager redacts it defensively from free-form rclone/pipeline output. Request
  bodies are never logged. Since 1.0.2 every request logs method, canonical path,
  HTTP status and duration at debug level, and server-side (≥500) failures log the
  stable error code plus the error object — no capability token, request body or
  response payload is ever included.
- **Request limits.** 32 KiB header cap, 256 KiB metadata-body cap
  (`PROPFIND`/`PROPPATCH`/`LOCK`), 20 GiB PUT cap (configurable), 10 min socket
  inactivity timeout, keep-alive and header timeouts. Oversized requests get
  `413` and the connection is closed.
- **Path hardening.** Every segment is URL-decoded and then validated: no
  `.`/`..`, no NUL, no encoded `/` or `\` inside a segment, no trailing dot or
  space, no Windows reserved device names (`CON`, `NUL`, `COM1`, `LPT1`, ...).
  Literal `\` is normalised to `/`; duplicate slashes collapse. The provider
  only ever receives canonical POSIX paths rooted at `/`.
- **Never exposed to the network.** The endpoint is for the local rclone
  process; it must not be bound to LAN interfaces or proxied.

## 3. Why rclone + WinFsp

- **WinFsp** is the de-facto Windows FUSE implementation (MIT/GPLv3, signed,
  ~2 MB MSI). It provides the kernel file-system driver and the drive letter.
- **rclone** already implements a production-grade WebDAV client plus a full
  VFS layer: read cache, write-back cache, upload-on-close, directory caching
  and mount lifecycle. `rclone mount` with `--vfs-cache-mode full` bridges
  WinFsp to our WebDAV endpoint without writing a kernel driver or a second
  storage client.
- Both are vendored (`vendor/rclone/rclone.exe`, `vendor/winfsp/*.msi`) and
  shipped as `extraResources` (`rclone/`, `winfsp/`), so no download at runtime.

## 4. WebDAV compatibility notes

Implemented for rclone 1.76 and generic clients (no new dependencies; raw
`node:http`):

- `OPTIONS` → `DAV: 1, 2`, `MS-Author-Via: DAV` (needed by several clients).
- `PROPFIND` `Depth: 0` and `Depth: 1`; `Depth: infinity` → `403`.
  `multistatus` uses the `DAV:` namespace and returns `resourcetype`
  (`<collection/>` for folders), `getcontentlength`, `getlastmodified`
  (RFC 1123), `creationdate` (ISO 8601), `getetag` (quoted), `getcontenttype`,
  `supportedlock`/`lockdiscovery`. Hrefs are percent-encoded and include the
  capability-token prefix; collection hrefs end with `/` (rclone relies on
  both behaviours, the same way it handles path-prefixed servers such as
  Nextcloud).
- `GET`/`HEAD` with `Range: bytes=a-b`, `bytes=a-`, `bytes=-n` → `206` +
  `Content-Range`; unsatisfiable ranges → `416` with `bytes */size`; multipart
  ranges are ignored and served as a full `200`. `If-None-Match` → `304`.
- `PUT` supports `Content-Length` and chunked bodies, streams into
  `beginWrite`/`write`/`finish` with backpressure, aborts cleanly (`abort()`) on
  socket errors, and returns `201`/`204`. `finish()` is called at most once.
- `DELETE` file and tree (`removeTree`) → `204`; `MKCOL` → `201`, existing →
  `405` (rclone's `mkdir` treats that as success), missing parent → `409`.
- `MOVE`/`COPY` accept `Destination` as an absolute URL or path, honour
  `Overwrite: T/F`, and use `provider.copy` when present, otherwise a
  streaming (optionally recursive) copy.
- `PROPPATCH` → `207` with the properties accepted-but-ignored. `LOCK`/
  `UNLOCK` return minimal, valid `DAV: 2` responses so locking-aware clients
  proceed (locks are not enforced: single-client design).
- Errors: `404` missing, `405` wrong method/existing MKCOL, `409` conflicts,
  `412` `If-Match`/`Overwrite: F`, `413` limits, `415` MKCOL body, `507` out of
  space, `403` forbidden, `400` bad path/host, `401` unauthenticated.

## 5. WinFsp consent / installation flow

1. App start / mount screen calls `detectWinFsp()` (registry
   `HKLM\SOFTWARE\WOW6432Node\WinFsp` first, then
   `C:\Program Files (x86)\WinFsp\bin\winfsp-x64.dll` version info). The result
   feeds `DriveStatus.driverInstalled` / `driverVersion`.
2. If missing, the UI shows an explicit consent dialog explaining that a
   kernel driver from the official WinFsp project will be installed (UAC).
3. Only after consent, the app calls `installDriver()`. It runs **one**
   PowerShell command:
   `Start-Process msiexec.exe -ArgumentList '/i "<msi>" /qn /norestart' -Verb RunAs -Wait -PassThru`,
   so Windows itself shows the UAC prompt. No `-ExecutionPolicy Bypass`, no
   generated script files.
4. Result mapping: `started` (driver detected afterwards), `declined` (UAC
   cancelled, msiexec 1602, or "operation was canceled by the user" — never
   retried automatically), `failed` (`E_MSI_MISSING`, `E_INSTALL_<msiexec
   code>`, `E_POWERSHELL_FAILED`, `E_DRIVER_NOT_DETECTED`), or
   `already_installed`. `MountSetupResult` compatible.
5. `mount()` refuses with `E_DRIVER_MISSING` while the driver is absent.

The app itself runs as `asInvoker`; only the MSI is elevated. This subsystem
never attempts a silent/administrator install.

## 6. Cache and config locations

Everything lives under `<dataDir>/mount/` (`dataDir` = `userData` or
`SIDERALE_DATA_DIR` / portable data dir):

| Path | Purpose |
| --- | --- |
| `mount/rclone.conf` | Isolated config with one `[siderale]` webdav remote (generated per mount, deleted on unmount/dispose, mode 0600). The token is `rclone obscure`-d, not plain text. |
| `mount/rclone.log` | rclone log (`--log-level INFO`), used for early-failure diagnostics and the UI log view. |
| `mount/staging/` | rclone VFS cache (`--cache-dir`, `--vfs-cache-mode full`): in-flight uploads, downloaded reads and write-back. Exposed to the UI as `DriveStatus.stagingPath`. |
| `mount/rclone.conf.<pid>.<ts>.tmp` | Transient atomic-write temp file (renamed immediately). |

Cache budget: `--vfs-cache-max-size` comes from settings
(`stagingMaxBytes`, fallback `cacheMaxBytes`, default 10 GiB), formatted as an
rclone binary size suffix (e.g. `10G`). Age: `--vfs-cache-max-age 24h`.

The generated mount command (exactly, see `buildMountArgs`):

```
rclone mount siderale: S: --config <config> --volname "Siderale Drive"
  --vfs-cache-mode full --vfs-cache-max-size <size> --vfs-cache-max-age 24h
  --dir-cache-time 30s --poll-interval 0 --no-console --log-file <log>
  --log-level INFO --file-perms 0666 --dir-perms 0777 --cache-dir <staging>
```

`--network-mode` is intentionally **not** used (fixed disk semantics, better
compatibility for apps that expect a normal volume).

## 7. Status and error codes

`MountManager.status()` returns the shared `DriveStatus` contract:
`mounted`, `letter`, `mode` (`winfsp` | `unmounted`), `driverInstalled`,
`driverVersion`, `ready`, `busy`, `errorCode`, `stagingPath`.

Stable `errorCode` values:

| Code | Meaning |
| --- | --- |
| `E_SERVER_START` | Loopback WebDAV server could not start. |
| `E_INVALID_LETTER` | Letter is not `A`..`Z`. |
| `E_LETTER_IN_USE` | Letter already has a visible root, or is the system drive. |
| `E_DRIVER_MISSING` | WinFsp is not installed. |
| `E_RCLONE_MISSING` / `E_RCLONE_SPAWN` / `E_RCLONE_CONFIG` / `E_RCLONE_OBSCURE` | rclone binary/config/subprocess problems. |
| `E_MOUNT_FAILED` | rclone exited before the drive appeared (wrapped rclone detail). |
| `E_MOUNT_TIMEOUT` | Drive letter did not appear within the readiness timeout. |
| `E_MOUNT_LOST` | rclone exited after a successful mount. |
| `E_UNMOUNT_PENDING` / `E_UNMOUNT_STOP_FAILED` | Unmount could not confirm that the drive/process disappeared. |
| `E_BUSY` | Another mount/unmount is already running. |

## 8. Known limits / design notes

- **Single-writer semantics.** WebDAV has no cross-process lock enforcement;
  the drive is meant for one machine and one Siderale user. Concurrent writers
  are last-write-wins at the storage engine.
- **Upload-on-close.** With `--vfs-cache-mode full`, rclone stages writes in
  the VFS cache and uploads when a file is closed/flushed. Until then an
  upload exists only on local disk (that is what `stagingPath` shows), and the
  engine sees the file when the upload completes.
- **Opening files that are still uploading** (e.g. copying a file inside the
  mounted drive) may go through the cache; large random-access workloads pay
  for the full-file download.
- **WinFsp is required on the machine.** Without it `rclone mount` fails with
  "cannot find winfsp" (detected and mapped to `E_DRIVER_MISSING`). Actually
  creating a drive letter cannot be tested on a machine without the driver;
  the WebDAV server, rclone client integration, token flow, config generation
  and error handling are all covered by the real tests below.
- **No WebDAV multipart ranges** and no `Depth: infinity`; both are irrelevant
  for rclone and most clients.
- **Token lifetime** is one mount cycle; diagnostics (`getMountUrl()`) returns a
  URL containing the token - display it only behind a "show diagnostics"
  action and never write it to logs.
- **No admin rights at runtime** unless the user accepts the WinFsp UAC prompt;
  the app never installs silently.

## 9. Tests

```powershell
node scripts/test-mount.mjs                 # all mount suites (WebDAV + rclone + WinFsp + manager)
node scripts/test-mount.mjs --only=webdav   # WebDAV protocol/security tests
node scripts/test-mount.mjs --only=rclone   # real rclone.exe integration tests
node scripts/test-mount.mjs --only=winfsp   # WinFsp detect/install-mapping tests
node scripts/test-mount.mjs --only=mount-manager
node scripts/test-mount.mjs --keep          # keep temp dirs + rclone evidence JSONL
node scripts/drive-selftest.mjs             # full drive chain: real WinFsp + rclone + WebDAV, mock store
node scripts/verify-all.mjs                 # aggregate verification (typecheck + tests + self-test)
```

The runner bundles `src/main/mount/index.ts` with esbuild, starts real loopback
WebDAV servers, and runs the **official vendored rclone.exe** against them with
a real filesystem-backed provider (`lsd`, `mkdir`, `copyto` both directions,
`copy`, `lsjson`, `cat --offset/--count`, `moveto`, `delete`, `purge`, hashes
verified). Every rclone command, exit code and output is recorded as evidence
and printed in the PASS/FAIL summary. WinFsp installation is never executed by
the tests (only detection, MSI location, command shape and result mapping via
a harmless `commandOverride`).

`node scripts/drive-selftest.mjs` complements the suites with a real end-to-end
mount on a machine where WinFsp is installed: mount a letter, write/read a file,
rename, list, write a multi-chunk 20 MiB file, verify SHA-256, wait for the
rclone write-back/upload, delete, unmount. It uses the local simulated Telegram
store (`--local-test`) so it does not touch an account. Final 1.0.2 runs:
**105/105 mount/WebDAV** tests (`artifacts/mount-final.log`) and **124/124
unit/integration** (`artifacts/tests-final.log`); all real-account test files were
deleted and the final index reports `active=0`. In 1.0.2 the real-account checks
additionally cover cold thumbnails (JPG 74 ms, PNG 6 ms, MP4 8 ms) and
VLC streaming/seeking from `S:` (start/seek 0 s ≈5.9 s, seek 150 s ≈7.4 s,
seek 320 s ≈6.3 s); the test PC has no default media player and PDF has no
Windows thumbnail provider (`0x8004B200`). Exact counts and evidence are in
`CHANGELOG.md` / `artifacts/`; do not duplicate counts here when the suites
change.

## 10. Wiring for `src/main/index.ts` / `src/main/ipc.ts`

`src/main/mount/index.ts` re-exports the public API. The lead agent only needs:

```ts
import {
  MountManager,
  detectWinFsp,
  installDriver,
  type MountManagerDeps,
  type DriveStatus,
} from './mount';

const mountManager = new MountManager({
  dataDir,                       // same dataDir used by Logger/SettingsStore
  logger,                        // existing services/logger Logger instance
  provider: driveProvider,       // engine implementing DriveProvider
  options: { winfspMsiPath: undefined }, // optional overrides (tests/diagnostics)
});

// bootstrap
const mountInfo = await mountManager.init();
// -> { port, url, driverInstalled, driverVersion, stagingPath, configPath, logFile, rcloneVersion }

// IPC handlers (DriveStatus / MountSetupResult from src/shared/types)
mountManager.status();                                  // DriveStatus
await mountManager.mount(settings.driveLetter, {        // DriveStatus
  stagingMaxBytes: settings.stagingMaxBytes,
  cacheMaxBytes: settings.cacheMaxBytes,
});
await mountManager.unmount();                           // DriveStatus
await mountManager.installDriver();                     // MountSetupResult-compatible
await mountManager.refreshDriver();                     // WinFspInfo

// push status to renderer
const offStatus = mountManager.onStatusChange((status) => broadcast('drive', status));
const offLog = mountManager.onLog(({ level, message }) => logger.info?.('mount', message));

// app quit
await mountManager.dispose();   // stops rclone tree, stops server, clears token
```

Note: `mount()`/`unmount()` never throw for expected failures - they return the
updated `DriveStatus` with a stable `errorCode`. `installDriver()` must be
called only from the consented path of the UI, and `detectWinFsp()` can drive
the consent dialog before that.
