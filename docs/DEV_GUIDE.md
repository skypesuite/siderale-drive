# Developer guide — Guida per sviluppatori

**Siderale Drive 1.1.0** · Electron + React + WinFsp/rclone · Last updated 2026-12-03
English first, Italian below. / Prima l'inglese, poi l'italiano.

---

## English

### 1. Stack and rationale

| Layer | Choice | Why |
| --- | --- | --- |
| Desktop shell | Electron 45.5.0 | Mature Windows desktop runtime, `safeStorage` (DPAPI), tray, autostart, single-instance lock |
| UI | React 19.3.1 + React DOM (esbuild bundle, no framework router) | Small custom design system; hash routing keeps it simple |
| Language | TypeScript 5.9.3, strict | Shared types between main, preload and renderer (`src/shared/types.ts`) |
| Telegram | GramJS (`telegram` 2.26.22) | Official MTProto API, typed, pure JS (no native build step) |
| AES/IGE | `vendor/aes-ige` (original MIT package, `pnpm-workspace.yaml` override) | Replaces the GPL-3.0-or-later `@cryptography/aes` transitive dependency; Node `crypto` based. 1.0.2 performance rewrite (persistent ECB cipher, buffer-native IGE, CTR endianness fix): ~40× IGE, correctness in FIPS-197/OpenSSL/differential tests. See [aes-ige.md](aes-ige.md) |
| Mount | WebDAV loopback server + bundled rclone 1.76.0 + WinFsp 2.2.26323 | Writing a Windows kernel driver is out of scope; rclone already implements a production-grade WebDAV client and VFS cache, WinFsp is the standard signed driver |
| Packaging | electron-builder 26.18.0 (NSIS per-user + portable) | Reproducible Windows packaging without a CI requirement |
| Tests | `node:test` + esbuild bundling | No extra test framework dependency |

There is **no** runtime local database: the index is a JSON file (`index/index.json`), atomically replaced with `tmp` + `rename`. Queues and settings use the same pattern. This keeps inspection and recovery easy for a personal tool.

**1.0.1 design changes worth knowing:**

- The real Telegram store is attached to the drive through a lifecycle link after login/restore/reconnect (`real-backend.ts`); a detached proxy must not silently keep the mock store.
- The Telegram session is **DPAPI-only**. `session-policy.ts` + `session-vault.ts` refuse to persist a plaintext session unless `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` (test/CI only). A legacy `PLAIN` file is deleted and ignored.
- External URLs go through `src/main/security/external-links.ts` (strict HTTPS host allowlist + optional `SIDERALE_PROJECT_URL` host for forks). Both `setWindowOpenHandler` and `backend.openExternal` use it; blocked URLs are logged redacted.
- Real transfer limits live in `src/main/engine/limits.ts` (`DynamicSemaphore` for download concurrency, `ThroughputLimiter` for upload throughput). Upload concurrency is enforced by the transfer pump; device name is passed to GramJS as `deviceModel` and a change restarts the client with the saved session.
- The space model is presentation-only: `src/renderer/lib/space.ts` always reports **Unlimited** capacity and the space API returns `limitBytes: null`; the UI must not show a capacity bar or percentage. The 50 GB threshold is a responsible-use reminder.

**1.0.2 design changes worth knowing:**

- **Live Drive refresh** is renderer-side and pure: `src/renderer/lib/live-refresh.ts` provides a 300 ms trailing-edge debouncer and a monotonic request sequencer. `DrivePage.tsx` subscribes to `drive`/`space` events, silently reloads the current folder, refreshes on window focus and after mount/unmount; stale responses are discarded. Final measured: row appears 5.4 s after an Explorer-style copy, deletion removal 0.33 s. The backend already broadcasts those events for every structural change, so the list reflects Explorer/WebDAV writes, completed transfers and multi-PC merges.
- **On-demand index sync** is `sync.check()` → `SyncCheckResult { merged, generation, online }` (`src/shared/types.ts`, IPC `sync:check`, backend `checkForChanges()`): pull newest remote index generation, merge, force-push pending local changes, never throw when offline. The pure classification lives in `src/renderer/lib/sync-check.ts` (merged/unchanged/offline) and is unit-tested; it was verified live on a real session (toast + generation).
- **Account logout** is implemented in the UI: `SettingsPage.tsx` Account section and `Sidebar.tsx` account menu → `api.auth.logout()` → backend `RealBackend.logout()` unmounts `S:`, detaches/stops the store, calls Telegram `auth.logOut` best-effort, clears the local session vault and broadcasts `logged_out`; the renderer returns to login/QR. API credentials, index and settings are kept. The logout order is unit-tested.
- **Recovery-key export** uses the in-memory vault key while the app is unlocked (`SecurityManager.exportRecovery()`), so no passphrase re-entry is needed; a locked vault requires the passphrase (or an unlock first). Covered by 10/10 encryption/onboarding checks and 6/6 locked-vault restart checks.
- **Space API** returns `usedBytes` with **`limitBytes: null`** (no declared total quota); `space.ts` always renders **Unlimited** and the 50 GB threshold is only a reminder.
- **Telegram `getFile` range rules** are enforced in `src/main/services/telegram/remote-store.ts`: offsets are 4096-aligned; each request limit is a power of two that is a multiple of 4096 (`FILE_OFFSET_ALIGNMENT`); the request never crosses a 1 MiB document boundary and is clamped to the remaining document bytes. This fixes `LIMIT_INVALID` and is what enables cold ranged reads.
- **Exact-range provider reads**: `src/main/engine/provider.ts` fetches unencrypted chunks as exact `downloadRange(from, length)` calls instead of whole 16 MiB parts; encrypted chunks still go through `loadChunk` because AES-GCM authenticates the whole payload. This is the streaming/seek fast path.
- **WebDAV diagnostics**: every request logs method, canonical path, status and duration; server-side (≥500) failures log the stable error code and the error object, never the capability token, request bodies or payloads.
- **Test-DC harness forces the real endpoint**: GramJS `testServers` only changes WebSocket URLs, so the harness (`src/main/dev/telegram-dc-harness.ts` + `scripts/test-telegram-dc.mjs`) forces `session.setDC(id, address, port)` from `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT` (default DC2 `149.154.167.40:443`) and allows test sign-up only with `SIDERALE_TELEGRAM_TEST_DC=1` + `SIDERALE_TEST_SIGNUP=1`.

**1.1.0 design changes worth knowing:**

- **One permanent-deletion pipeline.** `provider.ts` has a single `deleteSubtree()` path used by the UI (`removePaths()`) and by WebDAV `DELETE` (`remove()`, `removeTree()`): it snapshots staging paths and chunk message ids, cancels running jobs and drops their history, tombstones the subtree, securely deletes staging files and purges the chunk cache, then queues the Telegram message deletion. Folders are deleted recursively. The queue is persistent and retried forever by the transfer manager (`deletionState()` → `{pending, lastError}`).
- **Anonymous tombstones.** `index-store.ts` keeps tombstones with only id/parent/deleted/version/mtime (`anonymizeTombstone`), migrates 1.0.x tombstones that still carry sensitive fields, and sweeps them after `TOMBSTONE_TTL_MS` (7 days). Do not add name/size/hash/chunk data to a tombstone.
- **Deletion entry points:** `DrivePage.tsx` row action/menu/details panel/multi-selection, `TransfersPage.tsx` Actions column (`delete` on completed transfers → deletes the file; `cancel and delete` on active/queued), File Explorer `Del` via WebDAV, and `Settings → Security → Clear log and history` (`logs.clearAll()` clears the log and completed/canceled/failed history, keeping active jobs and pending deletions). IPC: `drive:remove`, `transfers:delete`, `drive:deletion-state`, `logs:clear-all`.
- **Anonymous logs.** `logger.ts` `redact()` removes Windows/UNC/POSIX paths, bare file names with an extension, URLs and long hashes/UUIDs (stable salted anonymous ids). Legacy log files are wiped on the first 1.1.0 start. Log the operation/code/status/duration, never a file name.
- **Recovery export to a chosen path.** The 1.1.0 flow uses `SecurityService.exportRecoveryTo(targetPath)` (native Save dialog in the main process) and never writes the key into the app data folder; `hasLegacyRecovery()` / `deleteLegacyRecovery()` handle old copies. The old `SecurityManager.exportRecovery()` remains only for compatibility/tests.
- **Startup vault prompt.** `UnlockPrompt.tsx` is rendered by the shell when `security.encryptionEnabled && security.locked`; it asks for the passphrase at startup (can be postponed with “Later”, re-opened from Settings via `UNLOCK_PROMPT_EVENT`) and mounts the drive after a successful unlock.
- **Compile-time session policy.** The plaintext fallback is dead-code-eliminated in production by `__SIDERALE_ALLOW_PLAINTEXT__ = false` (`scripts/build.mjs`; `session-policy.ts`); only the test bundle sets it to `true`. There is no runtime env variable. Verify the packaged `app.asar` with `scripts/verify-no-plaintext.mjs`.
- **SPDX headers.** `scripts/add-spdx.mjs` adds `SPDX-License-Identifier: MIT` + copyright to `src/`, `tests/`, `scripts/` and `vendor/` (excluding ambient `.d.ts` and minified files); keep it green before publishing.

### 2. Repository layout

```
src/
  main/
    index.ts                 app lifecycle, window, tray, autostart, screenshot session
    ipc.ts                   typed IPC handlers + input validation
    security/
      external-links.ts      HTTPS host allowlist for window.open/openExternal
    dev/selftest.ts          end-to-end drive self-test (--local-test harness)
    dev/telegram-dc-harness.ts real-Telegram test-DC acceptance harness
    engine/
      provider.ts            DriveProvider implementation: list/read/write/move/delete
      index-store.ts         nodes, paths, tombstones, version merge, conflict rename
      index-sync.ts          remote index push/pull, generations, encryption of the index
      chunker.ts             16 MiB chunking, SHA-256, name sanitisation
      crypto.ts              scrypt KDF, AES-256-GCM payloads, vault, recovery file
      security.ts            vault lifecycle (create/unlock/disable/export/import)
      session-policy.ts      pure DPAPI-only session policy (testable without Electron)
      session-vault.ts       DPAPI session storage (Electron safeStorage)
      credentials.ts         bundled vs custom API credentials (DPAPI)
      transfers.ts           upload queue, retries, flood-wait handling, deletions
      limits.ts              DynamicSemaphore + ThroughputLimiter for real settings
      cache.ts               bounded local read cache
      real-backend.ts        Backend implementation used by the real app
      mock-remote.ts         in-memory RemoteStore for tests
      onboarding.ts          first-run state
      mount-controller.ts    interface between backend and mount subsystem
    mount/
      provider.ts            frozen DriveProvider contract (do not modify casually)
      webdav-server.ts       loopback WebDAV server with capability token
      rclone.ts              rclone detection/verification/config/mount/stop
      winfsp.ts              driver detection + consented MSI installation
      mount-manager.ts       mount/unmount orchestration, status, errors
      common.ts              MountError, drive-letter helpers, runCommand
    services/
      telegram/              GramJS service, remote store, pure helpers, contract
      logger.ts              in-memory + daily file log with redaction
      settings.ts            settings schema, sanitisation, persistence
      backend.ts             Backend interface used by IPC
      mock-backend.ts        demo backend (screenshots, local testing)
      real-backend-factory.ts wiring for the real app
  preload/index.ts           contextBridge API (no Node in the renderer)
  renderer/                  React app: pages, components, styles, i18n, lib/space.ts,
                             lib/live-refresh.ts (debounce + request sequencer),
                             lib/sync-check.ts (on-demand index check UI states)
  shared/
    types.ts                 domain types shared by all processes
    ipc.ts                   IPC channel names and API types
    locales/it.ts, en.ts     dictionaries (it.ts is the key source of truth)
tests/
  unit/                      node:test suites (crypto, chunker, index, engine, helpers,
                             i18n, aes-shim, live-refresh, sync-check, getFile ranges, …)
  unit/fixtures/             AES oracle vectors, the saved 1.0.1 shim reference
                             (aes-ige-1.0.1-reference.js) and other fixtures
  mount/                     WebDAV, rclone, WinFsp and MountManager suites
vendor/aes-ige/              MIT AES/IGE/CTR shim used by GramJS (source + LICENSE)
vendor/rclone/rclone.exe     official rclone 1.76.0 build (gitignored; fetch-vendor.mjs)
vendor/winfsp/               official WinFsp 2.2.26323 MSI + license (MSI gitignored)
assets/brand/                logo, icons (brand assets, all rights reserved)
build/                       NSIS script, icons used by electron-builder
scripts/                     build, start, shots, test runners, fetch-vendor,
                             drive-selftest, make-manuals, hashes, typecheck, verify-all,
                             bench-aes, test-telegram-dc, release-102-test, ui-verify-102
docs/                        user and developer documentation (including aes-ige.md,
                             PROVA_DUE_PC.md, FUNZIONI_UI.md)
```

### 3. Prerequisites

- **Windows 10/11 x64** (the app and the mount stack are Windows-only).
- **Node.js 24.x** (24.21.0 was used; `package.json` requires `>=20`). Electron 45.5.0 embeds Node 24.22.3.
- **pnpm** (the repository is a pnpm project; `pnpm-lock.yaml`, lockfile v9). The environment used to produce 1.0.0 did not have pnpm on `PATH`; verify your own setup.
- The binary dependencies under `vendor/rclone/` and `vendor/winfsp/*.msi` are **not committed** (they are gitignored to keep the repository small). Restore them with the pinned downloader before building or testing the mount stack:

  ```powershell
  node scripts/fetch-vendor.mjs
  ```

  The script downloads the official rclone 1.76.0 Windows x64 archive and the WinFsp 2.2.26323 MSI and verifies their pinned SHA-256 values, so every developer builds against the same bytes. WinFsp installation is required only to test the actual drive letter; WebDAV/rclone tests run without the driver.
- `vendor/aes-ige` **is** committed (small original source) and is wired through `pnpm-workspace.yaml`:

  ```yaml
  overrides:
    "@cryptography/aes": "file:vendor/aes-ige"
  ```

  Run `pnpm install` after changing that package so `node_modules/@cryptography/aes` points at the local MIT shim instead of the GPL upstream package.

```powershell
pnpm install
```

`.npmrc` sets `node-linker=hoisted` and `auto-install-peers=true`. `pnpm-workspace.yaml` allows build scripts only for `electron` and `esbuild`.

### 4. Build and run

```powershell
node scripts/build.mjs            # main + preload + renderer (production defines)
node scripts/build.mjs --dev      # development defines + renderer sourcemap
node scripts/build.mjs --only=renderer
node scripts/start.mjs            # build then launch Electron
node scripts/start.mjs --demo     # demo backend (sample data, screenshots)
```

Build outputs:

- `dist/main/index.cjs` (main process, CommonJS, `packages: external`)
- `dist/preload/index.cjs`
- `dist/renderer/app.js`, `index.html`, brand assets
- `dist/renderer/build-meta.json` (version, date, `hasKey`, dev flag)

The renderer is a single esbuild IIFE bundle; there is no dev server or HMR. Re-run the build and relaunch after UI changes.

`node scripts/shots.mjs` builds, captures the login and app screens (Italian and English) into `artifacts/screenshots/` (`login/login.png`, `app/it-*.png`, `app/en-*.png`). Curated copies used by the documentation live in `docs/screenshots/`.

`node scripts/drive-selftest.mjs` runs the full Windows drive self-test (real WinFsp + rclone + WebDAV chain with the local mock Telegram store, `--local-test`), proving the mount pipeline without a Telegram account. It is a maintainer tool and is not shipped.

### 5. Telegram API credentials and test DC harness

The app needs its own Telegram `api_id` / `api_hash`. Mechanisms, in order of precedence:

1. **Custom credentials** saved at runtime: from the **sign-in screen** (“Enter API credentials” button) or Settings → Advanced after signing in; stored encrypted with DPAPI in `credentials.bin`. They win over bundled ones.
2. **Build-time bundled credentials:** create `.env.local` in the repository root (gitignored):

   ```
   SIDERALE_API_ID=123456
   SIDERALE_API_HASH=0123456789abcdef0123456789abcdef
   ```

   `scripts/build.mjs` reads `.env.local` (or `process.env.SIDERALE_API_ID` / `SIDERALE_API_HASH`, which take precedence over the file) and bakes the values into the bundles as `__SIDERALE_BUILD_API_ID__` / `__SIDERALE_BUILD_API_HASH__`. The build prints `hasApiKey=true|false`.
3. **No key:** the login screen shows the missing-key notice plus the credentials form; no network call is made until credentials exist (`E_NO_API_KEY`).

Never commit `.env.local`, sessions, hashes or credentials. `.gitignore` covers `.env*`, `secrets/`, `tools/`, `artifacts/`, `tmp/`, `dist/`, `release/`, and the downloaded vendor binaries.

Useful runtime environment variables:

| Variable | Effect |
| --- | --- |
| `SIDERALE_DATA_DIR` | overrides the data directory (tests/diagnostics) |
| `SIDERALE_TEST=1` / `--siderale-test-mode` | test mode (renderer console logging) |
| `SIDERALE_LOCAL_TEST=1` / `--local-test` | in-memory mock Telegram store (drive self-test) |
| `SIDERALE_SHOTS_DIR` | screenshot mode target directory (`scripts/shots.mjs`) |
| `SIDERALE_TELEGRAM_TEST_DC=1` | force the client to the **test DC** endpoint (requires test credentials) |
| `SIDERALE_TEST_SIGNUP=1` | allow first-login **sign-up** on the test DC for official test numbers; only honoured together with `SIDERALE_TELEGRAM_TEST_DC=1` |
| `SIDERALE_TEST_DC_ID` / `SIDERALE_TEST_DC_ADDRESS` / `SIDERALE_TEST_DC_PORT` | explicit test-DC endpoint override (validated; default DC2 `149.154.167.40:443`); GramJS `testServers` alone only changes WebSocket URLs |
| `SIDERALE_CREDENTIALS_DIR` | directory where the test-DC harness reads the DPAPI credentials in place (never copied into the repo) |
| `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` | **test/CI only**: re-enables the legacy marked-`PLAIN` session file; never set in production |
| `SIDERALE_RCLONE`, `SIDERALE_WINFSP_MSI`, `SIDERALE_APP_ROOT` | override vendored binary/MSI/app root paths (tests/diagnostics) |
| `SIDERALE_PROJECT_URL` | optional HTTPS project page for forks (added to the external-link allowlist) |

**Telegram test-DC harness.** The maintainer tooling includes a real-Telegram acceptance harness (`src/main/dev/telegram-dc-harness.ts`, driven by `node scripts/test-telegram-dc.mjs`, kept out of the installer) that exercises login, channel creation, upload, ranged download, index generations and deletion against the official Telegram test DC with a dedicated test account. It forces the real test-DC endpoint (GramJS `testServers` only changes WebSocket URLs) from `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT` (default DC2 `149.154.167.40:443`). Intended usage:

```powershell
# Test DC credentials are separate from production ones.
$env:SIDERALE_TELEGRAM_TEST_DC = "1"
$env:SIDERALE_TEST_SIGNUP = "1"          # only for test numbers needing first-login sign-up
$env:SIDERALE_CREDENTIALS_DIR = "C:\Users\<you>\AppData\Roaming\Siderale Drive"  # read in place
node scripts/test-telegram-dc.mjs
# optional explicit endpoint:
# $env:SIDERALE_TEST_DC_ID="1"; $env:SIDERALE_TEST_DC_ADDRESS="149.154.175.10"; $env:SIDERALE_TEST_DC_PORT="443"
```

**Status (1.1.0): blocked by Telegram, not by the app.** `auth.sendCode` succeeds on the test DCs (so transport/MTProto work), but sign-in with the reserved `99966XYYYY` numbers returns `PHONE_CODE_INVALID`. Attempts covered DC2 `149.154.167.40:443`, DC1 `149.154.175.10:443` while DC3 was not attempted (harness ready; known address `149.154.175.117:443`). The only official source consulted is <https://core.telegram.org/api/auth#test-accounts> (test numbers `99966XYYYY`, code `XXXXX`, X in 1..3); no broader Telegram policy is claimed. Unblocking requires a pre-registered test account or test credentials from the my.telegram.org test panel. Evidence: `artifacts/telegram-dc-102.log`, `telegram-dc-dc1.log`, `telegram-dc-test.json`.

### 6. Tests and verification

```powershell
node scripts/typecheck.mjs             # TypeScript strict, no emit
node scripts/test.mjs                  # unit/integration suites in tests/unit
node scripts/test.mjs --unit           # same
node scripts/test-mount.mjs            # all mount suites (WebDAV + real rclone + WinFsp + manager)
node scripts/test-mount.mjs --only=webdav
node scripts/test-mount.mjs --only=rclone
node scripts/test-mount.mjs --only=winfsp
node scripts/test-mount.mjs --only=mount-manager
node scripts/test-mount.mjs --keep     # keep temp dirs and rclone evidence JSONL
node scripts/drive-selftest.mjs        # full drive chain with real WinFsp/rclone + mock store
node scripts/bench-aes.mjs             # AES/IGE/CTR benchmarks (before/after shim)
node scripts/verify-all.mjs            # aggregate verification run
node scripts/hashes.mjs                # SHA-256 of release/*.exe -> artifacts/SHA256SUMS.txt
npm run test:mount                     # mount runner through the package script
```

Notes:

- `scripts/test.mjs` bundles `tests/**/*.test.ts(x)` and runs `node --test`. The `--e2e` flag is accepted by the runner but the mount suites are separate (`scripts/test-mount.mjs`).
- `scripts/test-mount.mjs` bundles `src/main/mount/index.ts` with esbuild, starts real loopback HTTP servers and invokes the vendored `rclone.exe`. WinFsp installation is never executed by tests (detection and result mapping only, via a harmless `commandOverride`).
- `tests/unit/aes-shim.test.ts` checks `vendor/aes-ige` against FIPS-197 vectors, the published OpenSSL IGE vectors, independent AES-256-IGE vectors and **3,446 random differential inputs** against the saved 1.0.1 reference (`tests/fixtures/aes-ige-1.0.1-reference.js`). It must stay green whenever the shim or the GramJS version changes; the full rationale is in [aes-ige.md](aes-ige.md).
- **1.0.2 evidence:** `artifacts/tests-final.log` (**124/124** unit/integration, including AES and logout order), `artifacts/mount-final.log` (**105/105** mount/WebDAV), `artifacts/logout-ui-e2e-102.json` (logout UI e2e **7/7**) and `artifacts/real-logout-102.json` (real logout/relogin **15/15**), `artifacts/final-state-102.json` (online, S: mounted, active=0), `artifacts/local-test-audit-102.json` (**10/10** onboarding/encryption incl. recovery export), `artifacts/local-lock-audit-102.json` (**6/6** locked-vault restart), `artifacts/ui-verify-102.json` (live refresh **5418 ms** appear / **328 ms** removal; use 5.4 s / 0.33 s in prose), `artifacts/thumbnails-final.json` (cold JPG 74 ms, PNG 6 ms, MP4 8 ms; PDF `0x8004B200` no provider), `artifacts/aes-bench-before.json` / `aes-bench-after.json`, `artifacts/release-102-test.log`. VLC streaming numbers are measured on the owner's PC (see README/manuals) because no default media player is installed there.
- **1.1.0 evidence (final, 2026-12-03):** `artifacts/tests-110-spdx.log` (**162/162** unit/integration, including the new deletion/privacy, session/vault, recovery and UI-wiring tests) and `artifacts/tests-11-integration.log`; `artifacts/e2e-110.json` (**22/22** end-to-end local-test deletion/privacy); `artifacts/local-encryption-110.json` (**5/5**: encryption enabled, vault locked after restart, startup passphrase prompt shown, unlock from the prompt, drive mounted after unlock); `artifacts/real-delete-110.json` + `artifacts/real-delete-ab-110.json` + `artifacts/channel-before-base.json` / `channel-after-upload.json` / `channel-after-delete.json` (real-account deletion); `artifacts/release-110.log` and `artifacts/SHA256SUMS.txt` (build + hashes); `artifacts/manuals-110.log` / `artifacts/shots-110.log` (PDF/screenshot pipeline). Mount/WebDAV: **105/105** re-run by the lead for 1.1.0; the 1.0.2 run remains in `artifacts/mount-final.log`.
- **Real-account cleanup:** 1.0.2 test files were all deleted (`active=0`, logout/relogin executed twice). 1.1.0 real-account deletion test: **3 MB uploaded** (3 × 1 MB), all three files deleted from the three entry points (Drive page, Transfers, File Explorer via `S:`), channel messages 1 → 4 → 2, final index `active=0`, anonymous tombstones, staging clean, transfer history and log without names, session left active and `S:` mounted and empty; **no logout/login** during the 1.1.0 test. “Check for changes now” was verified live on a real session in 1.0.2; the read-only Sync real-account test was **not authorized** (automatic tests only).
- Production licence audit: `pnpm licenses list --prod` (captured in `artifacts/licenses.json`) must show no GPL/AGPL/LGPL packages; 1.1.0 adds no dependencies.
- SPDX: `node scripts/add-spdx.mjs` adds `SPDX-License-Identifier: MIT` + copyright headers to `src/`, `tests/`, `scripts/` and `vendor/` (ambient `.d.ts` and minified files are excluded by design). At freeze **179/180** eligible files carry the header; the only exception is the one-off developer script an internal script. Run the script again if you add files before publishing.
- Production session check: `node scripts/verify-no-plaintext.mjs --asar release/win-unpacked/resources/app.asar` must exit 0 (no `SIDERALE_ALLOW_PLAINTEXT_SESSION` env escape hatch and no plaintext session writer/reader in the packaged bundle). The plaintext path exists only in the test bundle via the `__SIDERALE_ALLOW_PLAINTEXT__` compile-time define.
- **Evidence policy:** do not invent test results. 1.1.0 is verified by the automated suites, the local-test e2e run and the real-account deletion test performed by the owner; the Test DC is blocked (see §5). **Executed:** the real-account deletion test described above; encryption/vault only on the isolated `--local-test` instance. **Not executed/not authorized:** the two-PC guided test (guide only) and the read-only Sync real-account test. Commands, logs and results live in `docs/TEST_REPORT_1.1.0.md` (published with the release) and `artifacts/`.

### 7. Packaging

```powershell
npm run pack       # build + electron-builder NSIS + portable (release/)
npm run pack:dir   # unpacked app directory (faster iteration)
npm run dist       # build + package, --publish never
```

`electron-builder.yml`:

- `appId: dev.siderale.drive`, `productName: Siderale Drive`, `asar: true`, `npmRebuild: false`;
- `files`: `dist/**/*`, `package.json`, excluding source maps, `.ts`/`.tsx`, and **`dist/tests` / `dist/tests/**`** so the generated test folder never ships;
- `extraResources`: `vendor/rclone` → `resources/rclone`, `vendor/winfsp` → `resources/winfsp`, `assets/brand` → `resources/brand`, `docs/**/*.md` + `docs/**/*.pdf` → `resources/docs`, and the root documents (`LICENSE`, `SECURITY.md`, `THIRD-PARTY-NOTICES.md`, `TRADEMARK.md`, `README.md`, `README.it.md`, `CHANGELOG.md`) copied into `resources/docs/` so the About screen can open them;
- targets: NSIS per-user (`Siderale-Drive-Setup-<version>.exe`) and portable (`Siderale-Drive-Portable-<version>.exe`), Windows x64 only; the PDF manuals are generated by `node scripts/make-manuals.mjs` before packaging;
- NSIS customisation in `build/installer.nsh` adds the uninstall data-retention question; upgrades keep `%APPDATA%\Siderale Drive`;
- unsigned binaries; no auto-update. The app runs with `requestedExecutionLevel: asInvoker`; only the WinFsp MSI is elevated with UAC.

Release artifact hashes go to `SHA256SUMS.txt` (`node scripts/hashes.mjs`) and are referenced from `docs/TEST_REPORT_1.1.0.md`; do not embed version-specific hashes in the user documentation. The 1.1.0 binaries are `Siderale-Drive-Setup-1.1.0.exe` (SHA-256 `1d4e42f1…fc27b`) and `Siderale-Drive-Portable-1.1.0.exe` (SHA-256 `ad3b024a…0dcdd`); the full values are in `artifacts/SHA256SUMS.txt` and `release/SHA256SUMS.txt`.

### 8. Documentation shipping / About-screen links

The About screen opens local documents from `resources/docs/<file>`. 1.1.0 ships all of them (including `aes-ige.md`, `PROVA_DUE_PC.md`, `FUNZIONI_UI.md` and `COME_E_STATO_COSTRUITO.md` under `docs/`):

| About action | File under `resources/docs/` |
| --- | --- |
| User manual | `MANUALE_IT.md` (+ `MANUALE_IT.pdf`) |
| Install guide | `INSTALL_GUIDE.md` |
| Security | `SECURITY.md` |
| License | `LICENSE` |
| Third-party notices | `THIRD-PARTY-NOTICES.md` |
| Project page | `README.md` |

The installer also copies `TRADEMARK.md`, `README.it.md` and `CHANGELOG.md`. The WinFsp FLOSS exception requires the notice in the UI and in the docs: it is in this document, README, SECURITY, THIRD-PARTY-NOTICES and the manuals, and the About screen links to the third-party notices shipped inside the app.

Regenerate the manuals PDF with `node scripts/make-manuals.mjs` after editing `docs/MANUALE_IT.md` / `docs/MANUAL_EN.md`; the PDFs are shipped by `extraResources` (`docs/**/*.pdf`).

### 9. Code style and conventions

- TypeScript strict (`strict`, `noImplicitAny`, `noUncheckedIndexedAccess`), module resolution follows `tsconfig.json` paths.
- 2-space indentation, single quotes, semicolons, trailing-free style. No ESLint/Prettier configuration is committed: match the surrounding file.
- Small pure modules for logic that can be unit-tested (see `services/telegram/helpers.ts`, `engine/chunker.ts`, `engine/crypto.ts`, `engine/session-policy.ts`, `security/external-links.ts`, `renderer/lib/live-refresh.ts`, `renderer/lib/sync-check.ts`).
- Live-refresh rule: never reload the Drive list directly in an event handler; go through `createLiveRefresh` (debounce + sequence guard) so bursts and stale responses cannot break the UI.
- On-demand sync rule: `sync.check()` must return `{ merged, generation, online }` and must never throw when offline; classify the result through the pure `classifySyncCheckResult` helper.
- Telegram range rule: every `getFile` request must keep offsets 4096-aligned, use power-of-two limits that are multiples of 4096, never cross a 1 MiB document boundary and be clamped to the document size (see `remote-store.ts`). Do not “simplify” these clamps.
- All IPC handlers validate types and lengths (`src/main/ipc.ts`), and every channel is typed in `src/shared/ipc.ts`. The preload exposes only `contextBridge` functions, never `ipcRenderer`.
- Errors are propagated as stable `E_*` codes and mapped to user messages **plus hints** in `src/renderer/i18n/index.ts` + locales; do not build user text in the main process. Every failed command must be logged (main) and surfaced (toast) with the translated message + hint.
- File writes use `tmp` + `rename`; secrets never reach logs or the renderer.
- New network destinations are not allowed: Telegram API plus loopback WebDAV. External links go only through the allowlist. Any change here affects the privacy/security claims in README and SECURITY.
- UI space rules: show used bytes and the “Unlimited” label; never invent a total capacity, capacity bar or percentage. The used-space threshold is a reminder, not a limit.

### 10. Security rules for contributors

1. Never log or expose: phone numbers, login codes, passwords, `api_hash`, session strings, WebDAV tokens, passphrases, recovery keys. `logger.redact()` and `scrubForLog()` exist for this; use them.
2. The renderer runs with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` and a strict CSP in `src/renderer/index.html`. Do not weaken these.
3. The Telegram session must stay **DPAPI-only**. Do not add a plaintext fallback: it is compiled out of production by the `__SIDERALE_ALLOW_PLAINTEXT__` define (only the test bundle sets it to `true`). There is **no runtime environment variable**; check `scripts/verify-no-plaintext.mjs` and the session-policy tests if you touch the vault.
4. The WebDAV server must bind loopback only; the capability token is rotated on every mount and never logged. Do not add LAN binding, proxies or token-in-query options.
5. The vault stores only the salt/verifier/fingerprint; never persist the AES key or the passphrase.
6. Keep `vendor/aes-ige` original and MIT. Do not re-introduce the GPL `@cryptography/aes` package; run the AES shim tests after any GramJS upgrade there.
7. External links must go through `src/main/security/external-links.ts`. Do not pass renderer-provided URLs directly to `shell.openExternal` or `window.open`.
8. The WinFsp installation path must stay: explicit consent → one `Start-Process msiexec … -Verb RunAs` command → no silent install, no generated scripts, no `-ExecutionPolicy Bypass`.
9. Keep `del`/unlink paths validated (`E_INVALID_PATH`, reserved names) and avoid shell interpolation of user-controlled text.
10. Do not ship tests: keep the `dist/tests` exclusions in `electron-builder.yml`.
11. Keep the `getFile` range validation and the WebDAV diagnostics redaction: request logs may include method/path/status/duration and stable error codes, never the capability token, request bodies or payloads.

### 11. Adding translations

- The single source of truth for keys is `src/shared/locales/it.ts`. Add the key there first.
- Add the same key to `src/shared/locales/en.ts` with a natural translation (no machine-translation artifacts, no emoji).
- Interpolation placeholders must match exactly (`{name}`, `{count}`, …).
- `tests/unit/i18n.test.ts` enforces key parity, non-empty values, identical placeholder sets and the no-emoji rule. Run `node scripts/test.mjs` after editing dictionaries.
- `src/renderer/i18n/index.ts` derives the `MessageKey` type from the Italian dictionary, so a missing English key is a type error and a test failure. Error messages and hints are separate keys (`error.<code>` and `error.hint.<code>`); add both when introducing a new error code.
- For a new language: add a dictionary, extend the `Lang` union in `src/shared/types.ts` and the language switch UI, and update the parity test.

### 12. Release checklist

1. Bump `version` in `package.json` to the release version (1.1.0) and add a `CHANGELOG.md` entry. The release snapshot already says `1.1.0`; keep it in sync before packaging.
2. Ensure `.env.local` contains the release API credentials (never commit it), or confirm the release is intentionally keyless; the login screen supports entering credentials.
3. `pnpm install` clean; `node scripts/typecheck.mjs`; `node scripts/test.mjs` (**1.1.0 baseline: 162/162**); `node scripts/test-mount.mjs` (**1.1.0 baseline: 105/105**); `node scripts/drive-selftest.mjs` with WinFsp installed; `node scripts/e2e-110.mjs` (**22/22** deletion/privacy e2e); `node scripts/verify-no-plaintext.mjs --asar release/win-unpacked/resources/app.asar` after packaging.
4. Run the Telegram test-DC harness (`SIDERALE_TELEGRAM_TEST_DC=1`, `SIDERALE_TEST_SIGNUP=1` for official test numbers, `SIDERALE_CREDENTIALS_DIR` for in-place credentials) and record evidence in `docs/TEST_REPORT_1.1.0.md`. The harness forces the real DC endpoint via `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT`; the Test DC is currently blocked by Telegram (`PHONE_CODE_INVALID` after a successful `auth.sendCode`) — only the official source <https://core.telegram.org/api/auth#test-accounts> is authoritative here.
5. `npm run pack`; verify both `release/` artifacts; run `node scripts/hashes.mjs` to produce `SHA256SUMS.txt`.
6. Install on a clean Windows 10 and Windows 11 VM: SmartScreen flow, WinFsp consent/decline, keyless credentials form, QR and phone login, mount, copy/read/**complete delete (Drive page, multi-selection, details panel, Transfers, File Explorer `Del`)**, real-time list, “Check for changes now”, cold thumbnails/streaming, encryption enable/**recovery export via Save as**, **startup passphrase prompt with a locked vault**, **Clear log and history**, space API `limitBytes: null`, real concurrency/speed settings, used-space UI, tray/quit, upgrade from 1.0.0/1.0.1/1.0.2, uninstall data-retention prompt.
7. Run the guided two-PC test ([PROVA_DUE_PC.md](PROVA_DUE_PC.md)) with the portable build; record propagation times, conflict behaviour and the safe removal of the second session.
8. Regenerate the manuals PDF (`node scripts/make-manuals.mjs`) and refresh `docs/screenshots/` (screenshots must use the current UI; documentation references the same file names). The tracked GitHub banner is `docs/screenshots/github-banner.png` (1280×640).
9. Verify the About screen opens all bundled documents and that the WinFsp notice is reachable; verify the installer excludes `dist/tests` and `app.asar` contains no test files.
10. Publish `SHA256SUMS.txt` and the release notes; update the README status wording and `docs/TEST_REPORT_1.1.0.md` with the final evidence.
11. Record the final licence report (`pnpm licenses list --prod` → `artifacts/licenses.json`) and confirm no GPL/AGPL code and no new 1.1.0 dependencies. Also re-run `node scripts/add-spdx.mjs` and confirm every eligible source file has the SPDX MIT header before publishing.

### 13. Known gaps / follow-ups

- **Telegram Test DC is blocked at the test-sign-in step** (not by the app): `auth.sendCode` succeeds, sign-in returns `PHONE_CODE_INVALID`. Attempts covered forced DC2 `149.154.167.40`, DC1 `149.154.175.10` while DC3 was not attempted (harness ready; known address `149.154.175.117`); only the official source <https://core.telegram.org/api/auth#test-accounts> was consulted. Unblocking needs a pre-registered test account or test credentials from the my.telegram.org test panel.
- **Not executed / not authorized:** the guided two-PC test ([PROVA_DUE_PC.md](PROVA_DUE_PC.md)) was **not executed** (no consent; guide only); the read-only Sync real-account test was **not authorized** (automatic tests only). Encryption and vault were verified only on the isolated `--local-test` instance (**5/5**: enable, locked after restart, startup prompt, unlock, mount). The 1.0.2 real-account logout/relogin (executed twice, 15/15 checks) was **not repeated** for 1.1.0: the real-account deletion test used the existing session, with no logout/login.
- Streaming/thumbnail cold measurements depend on Windows thumbnail/WIC caches, account and network; only the final VLC numbers are documented (no default media player is installed on the test PC; PDF has no Windows thumbnail provider, `0x8004B200`).
- Binaries are unsigned and there is no auto-update; SmartScreen warnings are expected.
- Electron fuses are not customized; default build.
- Heavy multi-GB transfers and multi-PC propagation still deserve re-tests with the owner's account/network.
- The WinFsp MSI is GPLv3 with the FLOSS exception and stays an external component; do not link its code. The rest of the bundled tree is permissive.

---

## Italiano

### 1. Stack e motivazioni

| Livello | Scelta | Perché |
| --- | --- | --- |
| Shell desktop | Electron 45.5.0 | Runtime Windows maturo, `safeStorage` (DPAPI), tray, avvio automatico, istanza singola |
| Interfaccia | React 19.3.1 + React DOM (bundle esbuild, router custom) | Design system piccolo e su misura; routing via hash semplice |
| Linguaggio | TypeScript 5.9.3, strict | Tipi condivisi tra main, preload e renderer |
| Telegram | GramJS (`telegram` 2.26.22) | API MTProto ufficiale, tipizzata, JS puro |
| AES/IGE | `vendor/aes-ige` (pacchetto MIT originale, override in `pnpm-workspace.yaml`) | Sostituisce la dipendenza transitiva GPL-3.0-or-later `@cryptography/aes`; basato su `crypto` di Node. Riscrittura prestazionale 1.0.2 (cifratura ECB persistente, IGE buffer-native, correzione endianness CTR): ~40× su IGE, correttezza FIPS-197/OpenSSL/differenziale. Vedi [aes-ige.md](aes-ige.md) |
| Montaggio | server WebDAV su loopback + rclone 1.76.0 incluso + WinFsp 2.2.26323 | Scrivere un driver kernel Windows è fuori scope; rclone ha già client WebDAV e cache VFS di livello produzione, WinFsp è il driver firmato standard |
| Packaging | electron-builder 26.18.0 (NSIS per utente + portable) | Packaging Windows riproducibile senza CI |
| Test | `node:test` + bundling esbuild | Nessuna dipendenza da framework di test aggiuntivi |

Non esiste un database locale: l'indice è un file JSON sostituito atomicamente con `tmp` + `rename`. Code e impostazioni usano lo stesso schema.

**Cambi di progetto della 1.0.1 da conoscere:**

- L'archivio Telegram reale viene collegato all'unità da un lifecycle link dopo accesso/ripristino/riconnessione (`real-backend.ts`): un proxy staccato non deve continuare a usare lo store simulato.
- La sessione Telegram è **solo DPAPI**. `session-policy.ts` + `session-vault.ts` rifiutano di salvare in chiaro se `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` non è impostato (solo test/CI). Un vecchio file `PLAIN` viene eliminato e ignorato.
- I link esterni passano da `src/main/security/external-links.ts` (allowlist HTTPS rigorosa + eventuale host `SIDERALE_PROJECT_URL` per i fork); la usano sia `setWindowOpenHandler` sia `backend.openExternal`, e gli URL bloccati vengono registrati in forma oscurata.
- I limiti reali dei trasferimenti sono in `src/main/engine/limits.ts` (`DynamicSemaphore` per la concorrenza download, `ThroughputLimiter` per la velocità upload). La concorrenza upload è applicata dal pump dei trasferimenti; il nome dispositivo è passato a GramJS come `deviceModel` e la modifica riavvia il client mantenendo la sessione salvata.
- Il modello di spazio è solo di presentazione: `src/renderer/lib/space.ts` riporta sempre **Illimitato** e la space API restituisce `limitBytes: null`; l'interfaccia non deve mostrare barre di capacità o percentuali. La soglia di 50 GB è un promemoria di uso responsabile.

**Cambi di progetto della 1.0.2 da conoscere:**

- **Aggiornamento live della pagina Unità** lato renderer e puro: `src/renderer/lib/live-refresh.ts` fornisce un debounce trailing di 300 ms e un sequencer monotono delle richieste. `DrivePage.tsx` si iscrive agli eventi `drive`/`space`, ricarica in silenzio la cartella corrente, aggiorna sul focus e dopo monta/smonta; le risposte obsolete vengono scartate. Misure finali: riga comparsa 5,4 s dopo una copia in stile Explorer, rimozione 0,33 s.
- **Sincronizzazione dell'indice su richiesta**: `sync.check()` → `SyncCheckResult { merged, generation, online }` (tipo in `src/shared/types.ts`, IPC `sync:check`, backend `checkForChanges()`): pull della generazione remota più recente, merge, push forzato delle modifiche locali, nessuna eccezione quando offline. La classificazione pura è in `src/renderer/lib/sync-check.ts` ed è testata; è stata verificata dal vivo su una sessione reale (toast + generazione).
- **Logout account** implementato nell'interfaccia: `SettingsPage.tsx` (sezione Account) e `Sidebar.tsx` (menu account) → `api.auth.logout()` → `RealBackend.logout()` smonta `S:`, scollega/ferma lo store, chiama `auth.logOut` di Telegram best-effort, cancella la sessione locale e trasmette `logged_out`; il renderer torna all'accesso/QR. Credenziali API, indice e impostazioni restano. L'ordine del logout è coperto da test.
- **Esportazione chiave di recupero**: usa la chiave in memoria quando l'app è **sbloccata** (`SecurityManager.exportRecovery()`), senza reinserire la passphrase; con caveau bloccato serve la passphrase (o prima lo sblocco). Coperta da 10/10 controlli cifratura/onboarding e 6/6 riavvio con caveau bloccato.
- **Space API**: restituisce `usedBytes` con **`limitBytes: null`** (nessuna quota totale dichiarata); `space.ts` mostra sempre **Illimitato** e la soglia di 50 GB è solo un promemoria.
- **Regole degli intervalli `getFile`** applicate in `src/main/services/telegram/remote-store.ts`: offset allineati a 4096; limite di ogni richiesta potenza di due multipla di 4096 (`FILE_OFFSET_ALIGNMENT`); nessun attraversamento del confine di 1 MiB e clamp ai byte rimanenti del documento. Corregge `LIMIT_INVALID` e abilita le letture a intervalli a freddo.
- **Letture esatte nel provider**: `src/main/engine/provider.ts` legge i chunk non cifrati come `downloadRange(from, length)` esatti invece di intere parti da 16 MiB; i chunk cifrati passano ancora da `loadChunk` perché AES-GCM autentica l'intero payload. È il percorso veloce di streaming/seek.
- **Diagnostica WebDAV**: ogni richiesta registra metodo, percorso canonico, stato e durata; i guasti lato server (≥500) registrano codice errore stabile ed eccezione, mai il token di capacità, i corpi delle richieste o i payload.
- **Harness test DC che forza il vero endpoint**: `testServers` di GramJS cambia solo gli URL WebSocket, quindi l'harness (`src/main/dev/telegram-dc-harness.ts` + `scripts/test-telegram-dc.mjs`) forza `session.setDC(id, address, port)` da `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT` (default DC2 `149.154.167.40:443`) e consente la registrazione solo con `SIDERALE_TELEGRAM_TEST_DC=1` + `SIDERALE_TEST_SIGNUP=1`.

**Cambi di progetto della 1.1.0 da conoscere:**

- **Un'unica pipeline di eliminazione definitiva.** `provider.ts` ha un solo `deleteSubtree()` usato dalla UI (`removePaths()`) e dal `DELETE` WebDAV (`remove()`, `removeTree()`): salva percorsi di staging e message id dei chunk, annulla i job attivi e ne elimina la cronologia, mette una tomba al sottoalbero, cancella in modo sicuro lo staging e pulisce la cache dei chunk, poi accoda l'eliminazione dei messaggi Telegram. Le cartelle vengono eliminate ricorsivamente. La coda è persistente e ritentata all'infinito dal transfer manager (`deletionState()` → `{pending, lastError}`).
- **Tombe anonime.** `index-store.ts` conserva nelle tombe solo id/parent/deleted/version/mtime (`anonymizeTombstone`), migra le tombe 1.0.x che contengono ancora campi sensibili e le ripulisce dopo `TOMBSTONE_TTL_MS` (7 giorni). Non aggiungere nome/dimensione/hash/chunk a una tomba.
- **Punti di ingresso dell'eliminazione:** `DrivePage.tsx` riga/menu/dettagli/multiselezione, `TransfersPage.tsx` colonna Azioni (`delete` su completato → elimina il file; `annulla ed elimina` su attivo/in coda), `Canc` da Esplora file via WebDAV, e `Impostazioni → Sicurezza → Cancella registro e cronologia` (`logs.clearAll()` pulisce registro e cronologia completati/annullati/falliti, mantenendo job attivi ed eliminazioni in sospeso). IPC: `drive:remove`, `transfers:delete`, `drive:deletion-state`, `logs:clear-all`.
- **Log anonimi.** `redact()` di `logger.ts` rimuove percorsi Windows/UNC/POSIX, nomi di file con estensione, URL e hash/UUID lunghi (id anonimi stabili con salt locale). I vecchi file di log vengono eliminati al primo avvio della 1.1.0. Registra operazione/codice/stato/durata, mai un nome di file.
- **Export della chiave su percorso scelto.** Il flusso 1.1.0 usa `SecurityService.exportRecoveryTo(targetPath)` (dialogo Salva con nome nel main) e non scrive mai la chiave nella cartella dati dell'app; `hasLegacyRecovery()` / `deleteLegacyRecovery()` gestiscono le copie vecchie. Il vecchio `SecurityManager.exportRecovery()` resta solo per compatibilità/test.
- **Prompt del caveau all'avvio.** `UnlockPrompt.tsx` è renderizzato dallo shell quando `security.encryptionEnabled && security.locked`; chiede la passphrase all'avvio (posticipabile con «Più tardi», riapribile da Impostazioni via `UNLOCK_PROMPT_EVENT`) e monta l'unità dopo lo sblocco.
- **Politica di sessione a compilazione.** Il fallback in chiaro viene eliminato come dead code in produzione da `__SIDERALE_ALLOW_PLAINTEXT__ = false` (`scripts/build.mjs`; `session-policy.ts`); solo il bundle di test lo imposta a `true`. Non esiste variabile d'ambiente a runtime. Verifica l'`app.asar` pacchettizzato con `scripts/verify-no-plaintext.mjs`.
- **Header SPDX.** `scripts/add-spdx.mjs` aggiunge `SPDX-License-Identifier: MIT` + copyright a `src/`, `tests/`, `scripts/` e `vendor/` (esclusi `.d.ts` ambient e minificati); tienilo verde prima della pubblicazione.

### 2. Struttura del repository

Vedi l'elenco nella sezione inglese (2). In sintesi: `src/main/` (ciclo di vita, IPC, `security/`, `engine/`, `mount/`, servizi e livello Telegram), `src/preload/`, `src/renderer/`, `src/shared/`, `tests/unit` + `tests/mount` + fixture, `vendor/aes-ige` (MIT committato), `vendor/rclone` e `vendor/winfsp` (binari gitignored, ripristinati da `fetch-vendor.mjs`), `assets/brand`, `build/`, `scripts/`, `docs/`.

### 3. Prerequisiti

- **Windows 10/11 x64**.
- **Node.js 24.x** (usato 24.21.0; `package.json` richiede `>=20`). Electron 45.5.0 incorpora Node 24.22.3.
- **pnpm** (progetto pnpm, `pnpm-lock.yaml` v9). L'ambiente che ha prodotto la 1.0.0 non aveva pnpm nel `PATH`: verifica il tuo setup.
- I binari in `vendor/rclone/` e `vendor/winfsp/*.msi` **non sono committati**: ripristinali con `node scripts/fetch-vendor.mjs`, che scarica le release ufficiali e verifica gli SHA-256 fissati.
- `vendor/aes-ige` **è committato** (sorgente originale piccolo) ed è collegato via `pnpm-workspace.yaml`:

  ```yaml
  overrides:
    "@cryptography/aes": "file:vendor/aes-ige"
  ```

  Esegui `pnpm install` dopo aver modificato quel pacchetto, così `node_modules/@cryptography/aes` punta allo shim MIT locale e non al pacchetto GPL upstream.

```powershell
pnpm install
```

### 4. Build e avvio

```powershell
node scripts/build.mjs
node scripts/build.mjs --dev
node scripts/build.mjs --only=renderer
node scripts/start.mjs
node scripts/start.mjs --demo
```

Output in `dist/`. Il renderer è un unico bundle IIFE: nessun dev server né HMR, ricompila e riavvia. `node scripts/shots.mjs` genera gli screenshot in `artifacts/screenshots/`; le copie curate stanno in `docs/screenshots/`. `node scripts/drive-selftest.mjs` esegue il self-test completo della catena unità (WinFsp + rclone + WebDAV reali con store Telegram simulato) ed è uno strumento del manutentore, non distribuito.

### 5. Credenziali API e harness del test DC

Meccanismi, in ordine di precedenza:

1. **Credenziali personali** salvate a runtime dalla **schermata di accesso** (pulsante “Inserisci credenziali API”) o da Impostazioni → Avanzate dopo l'accesso; cifrate con DPAPI in `credentials.bin`, hanno priorità su quelle incluse.
2. **Credenziali incluse nella build:** crea `.env.local` (gitignored) con `SIDERALE_API_ID` / `SIDERALE_API_HASH`; `scripts/build.mjs` legge il file o le variabili d'ambiente (che hanno precedenza) e incorpora i valori; la build stampa `hasApiKey=true|false`.
3. **Nessuna chiave:** la schermata di accesso mostra l'avviso e il form credenziali; nessuna chiamata di rete finché non ci sono credenziali (`E_NO_API_KEY`).

Variabili d'ambiente utili:

| Variabile | Effetto |
| --- | --- |
| `SIDERALE_DATA_DIR` | cartella dati alternativa (test/diagnostica) |
| `SIDERALE_TEST=1` / `--siderale-test-mode` | modalità test |
| `SIDERALE_LOCAL_TEST=1` / `--local-test` | store Telegram simulato (self-test unità) |
| `SIDERALE_SHOTS_DIR` | modalità screenshot |
| `SIDERALE_TELEGRAM_TEST_DC=1` | forza il client sul **test DC** (servono credenziali di test) |
| `SIDERALE_TEST_SIGNUP=1` | consente la **registrazione** al primo accesso sui test DC per i numeri ufficiali di test; vale solo insieme a `SIDERALE_TELEGRAM_TEST_DC=1` |
| `SIDERALE_TEST_DC_ID` / `SIDERALE_TEST_DC_ADDRESS` / `SIDERALE_TEST_DC_PORT` | override esplicito dell'endpoint test DC (validato; default DC2 `149.154.167.40:443`); `testServers` di GramJS da solo cambia solo gli URL WebSocket |
| `SIDERALE_CREDENTIALS_DIR` | cartella in cui l'harness legge in place le credenziali DPAPI (mai copiate nel repository) |
| `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` | **solo test/CI**: riabilita il vecchio file di sessione `PLAIN`; mai in produzione |
| `SIDERALE_RCLONE`, `SIDERALE_WINFSP_MSI`, `SIDERALE_APP_ROOT` | override percorsi per test/diagnostica |
| `SIDERALE_PROJECT_URL` | URL HTTPS opzionale del progetto per i fork (aggiunto all'allowlist) |

**Harness del test DC.** Il tooling del manutentore include un harness di accettazione su Telegram reale (`src/main/dev/telegram-dc-harness.ts`, guidato da `node scripts/test-telegram-dc.mjs`, escluso dall'installer) che esercita accesso, creazione canale, upload, download a intervalli, generazioni dell'indice ed eliminazione contro il test DC ufficiale con un account dedicato. Forza il vero endpoint test DC (GramJS `testServers` cambia solo gli URL WebSocket) da `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT` (default DC2 `149.154.167.40:443`). Uso previsto:

```powershell
# Le credenziali del test DC sono separate da quelle di produzione.
$env:SIDERALE_TELEGRAM_TEST_DC = "1"
$env:SIDERALE_TEST_SIGNUP = "1"          # solo per numeri di test che richiedono la registrazione
$env:SIDERALE_CREDENTIALS_DIR = "C:\Users\<tu>\AppData\Roaming\Siderale Drive"  # lette in place
node scripts/test-telegram-dc.mjs
# endpoint esplicito opzionale:
# $env:SIDERALE_TEST_DC_ID="1"; $env:SIDERALE_TEST_DC_ADDRESS="149.154.175.10"; $env:SIDERALE_TEST_DC_PORT="443"
```

**Stato (1.1.0): bloccato da Telegram, non dall'app.** `auth.sendCode` riesce sui test DC (trasporto/MTProto funzionano), ma l'accesso con i numeri riservati `99966XYYYY` restituisce `PHONE_CODE_INVALID`. I tentativi hanno coperto DC2 `149.154.167.40:443`, DC1 `149.154.175.10:443` mentre DC3 non è stato eseguito (harness pronto; indirizzo noto `149.154.175.117:443`). L'unica fonte ufficiale consultata è <https://core.telegram.org/api/auth#test-accounts> (numeri `99966XYYYY`, codice `XXXXX`, X in 1..3); non viene dichiarata alcuna policy Telegram ulteriore. Per sbloccare serve un account di test pre-registrato o credenziali di test dal pannello my.telegram.org. Prove: `artifacts/telegram-dc-102.log`, `telegram-dc-dc1.log`, `telegram-dc-test.json`.

### 6. Test e verifica

```powershell
node scripts/typecheck.mjs
node scripts/test.mjs
node scripts/test-mount.mjs
node scripts/test-mount.mjs --only=webdav
node scripts/test-mount.mjs --only=rclone
node scripts/test-mount.mjs --only=winfsp
node scripts/test-mount.mjs --only=mount-manager
node scripts/test-mount.mjs --keep
node scripts/drive-selftest.mjs
node scripts/bench-aes.mjs
node scripts/verify-all.mjs
node scripts/hashes.mjs
npm run test:mount
```

Note:

- `scripts/test.mjs` compila `tests/**/*.test.ts(x)` ed esegue `node --test`; il flag `--e2e` è accettato ma le suite di montaggio sono separate (`scripts/test-mount.mjs`).
- `scripts/test-mount.mjs` avvia veri server HTTP su loopback e invoca il `rclone.exe` incluso; l'installazione di WinFsp non viene mai eseguita dai test (solo rilevamento e mappatura).
- `tests/unit/aes-shim.test.ts` verifica `vendor/aes-ige` contro vettori FIPS-197, i vettori IGE OpenSSL pubblicati, vettori AES-256-IGE indipendenti e **3.446 input differenziali random** rispetto al riferimento 1.0.1 salvato (`tests/fixtures/aes-ige-1.0.1-reference.js`): deve restare verde a ogni modifica dello shim o aggiornamento di GramJS; motivazioni complete in [aes-ige.md](aes-ige.md).
- **Prove 1.0.2:** `artifacts/tests-final.log` (**124/124** unit/integration, inclusi AES e ordine logout), `artifacts/mount-final.log` (**105/105** mount/WebDAV), `artifacts/logout-ui-102.json` (demo logout UI **4/4**), `artifacts/local-test-audit-102.json` (**10/10** onboarding/cifratura inclusa esportazione chiave), `artifacts/local-lock-audit-102.json` (**6/6** riavvio con caveau bloccato), `artifacts/ui-verify-102.json` (refresh live **5418 ms** comparsa / **328 ms** rimozione; in prosa 5,4 s / 0,33 s), `artifacts/thumbnails-final.json` (a freddo JPG 74 ms, PNG 6 ms, MP4 8 ms; PDF `0x8004B200` senza provider), `artifacts/aes-bench-before.json` / `aes-bench-after.json`, `artifacts/release-102-test.log`. I numeri VLC sono misurati sul PC del proprietario (vedi README/manuali) perché lì non è installato un lettore predefinito.
- **Prove 1.1.0 (finali, 2026-12-03):** `artifacts/tests-110-spdx.log` (**162/162** unit/integration, inclusi i nuovi test eliminazione/privacy, sessione/caveau, recupero e cablaggio UI) e `artifacts/tests-11-integration.log`; `artifacts/e2e-110.json` (**22/22** end-to-end local-test eliminazione/privacy); `artifacts/local-encryption-110.json` (**5/5**: cifratura attiva, caveau bloccato dopo riavvio, prompt passphrase all'avvio, sblocco dal prompt, unità montata dopo lo sblocco); `artifacts/real-delete-110.json` + `artifacts/real-delete-ab-110.json` + `artifacts/channel-before-base.json` / `channel-after-upload.json` / `channel-after-delete.json` (eliminazione reale); `artifacts/release-110.log` e `artifacts/SHA256SUMS.txt` (build + hash); `artifacts/manuals-110.log` / `artifacts/shots-110.log` (pipeline PDF/screenshot). Mount/WebDAV: **105/105** rieseguiti dal lead per la 1.1.0; l'esecuzione 1.0.2 resta in `artifacts/mount-final.log`.
- **Pulizia account reale:** i file di prova 1.0.2 sono stati tutti eliminati (`active=0`; logout/relogin eseguito due volte). Prova reale 1.1.0: **3 MB caricati** (3 file da 1 MB), tutti e tre eliminati dai tre punti (Unità, Trasferimenti, Esplora file via `S:`), canale 1 → 4 → 2 messaggi, indice finale `active=0`, tombe anonime, staging pulito, storico e registro senza nomi, sessione lasciata attiva e `S:` montata e vuota; **nessun logout/login** durante la prova 1.1.0. «Cerca modifiche ora» è stato verificato dal vivo su sessione reale nella 1.0.2; il test reale della sincronizzazione in sola lettura **non è stato autorizzato** (solo test automatici).
- Audit licenze di produzione: `pnpm licenses list --prod` (salvato in `artifacts/licenses.json`) non deve mostrare pacchetti GPL/AGPL/LGPL; la 1.1.0 non aggiunge dipendenze.
- SPDX: `node scripts/add-spdx.mjs` aggiunge `SPDX-License-Identifier: MIT` + copyright a `src/`, `tests/`, `scripts/` e `vendor/` (i `.d.ts` ambient e i file minificati sono esclusi per scelta). Al freeze **179/180** file idonei hanno l'header; unica eccezione lo script monouso an internal script. Riesegui lo script se aggiungi file prima della pubblicazione.
- Controllo sessione di produzione: `node scripts/verify-no-plaintext.mjs --asar release/win-unpacked/resources/app.asar` deve uscire con 0 (nessuna env var `SIDERALE_ALLOW_PLAINTEXT_SESSION` e nessun writer/reader di sessione in chiaro nel bundle pacchettizzato). Il percorso in chiaro esiste solo nel bundle di test tramite il define di compilazione `__SIDERALE_ALLOW_PLAINTEXT__`.
- **Politica delle prove:** non inventare risultati. La 1.1.0 è verificata dalle suite automatiche, dall'e2e local-test e dalla prova reale di eliminazione eseguita dal proprietario; il Test DC è bloccato (vedi §5). **Eseguiti:** prova reale di eliminazione descritta sopra; cifratura/caveau solo su istanza isolata `--local-test`. **Non eseguiti/non autorizzati:** prova guidata su due PC (solo guida) e test reale della sincronizzazione in sola lettura. Comandi, log e risultati stanno in `docs/TEST_REPORT_1.1.0.md` (pubblicato con la release) e `artifacts/`.

### 7. Packaging

```powershell
npm run pack
npm run pack:dir
npm run dist
```

`electron-builder.yml`: `appId dev.siderale.drive`, `productName Siderale Drive`, `asar: true`, `npmRebuild: false`; `files`: `dist/**/*` e `package.json` con esclusione di source map, `.ts`/`.tsx` e **`dist/tests` / `dist/tests/**`** (la cartella dei test non viene mai distribuita); `extraResources`: rclone, WinFsp, asset del marchio, `docs/**/*.md` + `docs/**/*.pdf` e copia dei documenti di radice (`LICENSE`, `SECURITY.md`, `THIRD-PARTY-NOTICES.md`, `TRADEMARK.md`, `README.md`, `README.it.md`, `CHANGELOG.md`) in `resources/docs/`; target NSIS per utente e portable, Windows x64; i manuali PDF si generano con `node scripts/make-manuals.mjs`; personalizzazione NSIS in `build/installer.nsh` (mantenimento dati in disinstallazione, aggiornamento in place che conserva `%APPDATA%`); binari non firmati, nessun auto-update; l'app gira `asInvoker`, solo l'MSI WinFsp viene elevato con UAC.

Gli hash degli artefatti vanno in `SHA256SUMS.txt` (`node scripts/hashes.mjs`) e sono citati in `docs/TEST_REPORT_1.1.0.md`; non incorporare hash specifici di versione nella documentazione utente. I binari 1.1.0 sono `Siderale-Drive-Setup-1.1.0.exe` (SHA-256 `1d4e42f1…fc27b`) e `Siderale-Drive-Portable-1.1.0.exe` (SHA-256 `ad3b024a…0dcdd`); i valori completi sono in `artifacts/SHA256SUMS.txt` e `release/SHA256SUMS.txt`.

### 8. Documenti e collegamenti dalla schermata Informazioni

La schermata Informazioni apre documenti locali da `resources/docs/<file>`; la 1.1.0 li include tutti (compresi `aes-ige.md`, `PROVA_DUE_PC.md`, `FUNZIONI_UI.md` e `COME_E_STATO_COSTRUITO.md` sotto `docs/`):

| Azione Informazioni | File in `resources/docs/` |
| --- | --- |
| Manuale utente | `MANUALE_IT.md` (+ `MANUALE_IT.pdf`) |
| Guida installazione | `INSTALL_GUIDE.md` |
| Sicurezza | `SECURITY.md` |
| Licenza | `LICENSE` |
| Licenze di terze parti | `THIRD-PARTY-NOTICES.md` |
| Pagina del progetto | `README.md` |

L'installer copia anche `TRADEMARK.md`, `README.it.md` e `CHANGELOG.md`. L'eccezione FLOSS di WinFsp richiede l'avviso nell'interfaccia e nei documenti: è in questo documento, README, SECURITY, THIRD-PARTY-NOTICES e nei manuali, e la schermata Informazioni rimanda agli avvisi di terze parti inclusi nell'app.

Rigenera i PDF con `node scripts/make-manuals.mjs` dopo aver modificato `docs/MANUALE_IT.md` / `docs/MANUAL_EN.md`; i PDF sono inclusi da `extraResources` (`docs/**/*.pdf`).

### 9. Stile di codice e convenzioni

- TypeScript strict; risoluzione moduli secondo `tsconfig.json`.
- Indentazione 2 spazi, apici singoli, punti e virgola. Nessuna configurazione ESLint/Prettier committata: segui lo stile del file.
- Moduli piccoli e puri per la logica testabile (`services/telegram/helpers.ts`, `engine/chunker.ts`, `engine/crypto.ts`, `engine/session-policy.ts`, `security/external-links.ts`, `renderer/lib/live-refresh.ts`, `renderer/lib/sync-check.ts`).
- Regola refresh live: non ricaricare la lista direttamente negli handler; passa da `createLiveRefresh` (debounce + guardia di sequenza) per evitare raffiche e risposte obsolete.
- Regola sync su richiesta: `sync.check()` deve restituire `{ merged, generation, online }` e non lanciare mai eccezioni quando offline; classifica il risultato con l'helper puro `classifySyncCheckResult`.
- Regola intervalli Telegram: ogni richiesta `getFile` deve avere offset allineati a 4096, limiti potenza di due multipli di 4096, nessun attraversamento del confine di 1 MiB e clamp alla dimensione del documento (vedi `remote-store.ts`). Non “semplificare” questi clamp.
- Tutti gli handler IPC validano tipi e lunghezze; i canali sono tipizzati in `src/shared/ipc.ts`; il preload espone solo funzioni `contextBridge`.
- Gli errori viaggiano come codici `E_*` stabili e vengono mappati nel renderer a **messaggio + suggerimento** (`error.<code>` e `error.hint.<code>`): non costruire testo utente nel main. Ogni comando fallito deve essere registrato (main) e mostrato (toast) con messaggio e hint tradotti.
- Le scritture su file usano `tmp` + `rename`; i segreti non finiscono mai nei log o nel renderer.
- Non aggiungere destinazioni di rete: solo API Telegram e WebDAV loopback; i link esterni passano solo dall'allowlist.
- Regole UI per lo spazio: mostrare byte usati ed etichetta “Illimitato”; mai inventare capacità, barre o percentuali. La soglia è un promemoria, non un limite.

### 10. Regole di sicurezza per i contributori

1. Non loggare né esporre numeri, codici, password, `api_hash`, sessioni, token WebDAV, passphrase, chiavi di recupero: usa `logger.redact()` e `scrubForLog()`.
2. Il renderer gira con `contextIsolation`, `sandbox`, `nodeIntegration: false` e CSP stretta: non indebolirli.
3. La sessione Telegram deve restare **solo DPAPI**. Non aggiungere fallback in chiaro: viene compilato fuori dalla produzione dal define `__SIDERALE_ALLOW_PLAINTEXT__` (solo il bundle di test lo imposta a `true`). **Non esiste una variabile d'ambiente a runtime**; controlla `scripts/verify-no-plaintext.mjs` e i test di session-policy se tocchi il caveau.
4. Il server WebDAV deve restare su loopback; il token viene ruotato a ogni montaggio e non va mai loggato. Niente binding LAN, proxy o token in query.
5. Il caveau salva solo sale/verificatore/impronta: mai la chiave AES o la passphrase.
6. Mantieni `vendor/aes-ige` originale e MIT. Non reintrodurre il pacchetto GPL `@cryptography/aes`; esegui i test AES dopo ogni aggiornamento di GramJS.
7. I link esterni devono passare da `src/main/security/external-links.ts`; non passare URL del renderer direttamente a `shell.openExternal` o `window.open`.
8. Il percorso di installazione WinFsp deve restare: consenso esplicito → un comando `Start-Process msiexec … -Verb RunAs` → nessuna installazione silenziosa, nessuno script generato, nessun `-ExecutionPolicy Bypass`.
9. Valida i percorsi di scrittura/eliminazione (`E_INVALID_PATH`, nomi riservati) ed evita l'interpolazione di testo utente in comandi di shell.
10. Non distribuire i test: mantieni le esclusioni `dist/tests` in `electron-builder.yml`.
11. Mantieni la validazione degli intervalli `getFile` e la redazione della diagnostica WebDAV: i log di richiesta possono contenere metodo/percorso/stato/durata e codici errore stabili, mai il token di capacità, i corpi delle richieste o i payload.

### 11. Aggiungere traduzioni

- La fonte unica delle chiavi è `src/shared/locales/it.ts`: aggiungi prima lì.
- Aggiungi la stessa chiave in `src/shared/locales/en.ts` con traduzione naturale (niente emoji o artefatti automatici).
- I segnaposto devono coincidere. `tests/unit/i18n.test.ts` verifica parità, valori non vuoti, placeholder e assenza di emoji.
- `src/renderer/i18n/index.ts` deriva `MessageKey` dal dizionario italiano: una chiave inglese mancante è errore di tipo e test rosso. I messaggi e i suggerimenti di errore sono chiavi separate (`error.<code>` e `error.hint.<code>`): aggiungi entrambe per un nuovo codice.
- Per una nuova lingua: dizionario, unione `Lang` in `src/shared/types.ts`, switch lingua e aggiornamento del test di parità.

### 12. Checklist di release

1. Porta `version` in `package.json` alla versione di release (1.1.0) e aggiungi la voce in `CHANGELOG.md`. Lo snapshot di release dice già `1.1.0`: tienilo allineato prima del packaging.
2. Assicurati che `.env.local` contenga le credenziali della release (mai committare) o conferma che la release è volutamente senza chiave; la schermata di accesso supporta l'inserimento credenziali.
3. `pnpm install` pulito; `node scripts/typecheck.mjs`; `node scripts/test.mjs` (**baseline 1.1.0: 162/162**); `node scripts/test-mount.mjs` (**baseline 1.1.0: 105/105**); `node scripts/drive-selftest.mjs` con WinFsp installato; `node scripts/e2e-110.mjs` (**22/22** e2e eliminazione/privacy); `node scripts/verify-no-plaintext.mjs --asar release/win-unpacked/resources/app.asar` dopo il packaging.
4. Esegui l'harness del test DC (`SIDERALE_TELEGRAM_TEST_DC=1`, `SIDERALE_TEST_SIGNUP=1` per i numeri di test ufficiali, `SIDERALE_CREDENTIALS_DIR` per credenziali lette in place) e registra le prove in `docs/TEST_REPORT_1.1.0.md`. L'harness forza il vero endpoint via `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT`; il Test DC è attualmente bloccato da Telegram (`PHONE_CODE_INVALID` dopo un `auth.sendCode` riuscito) — l'unica fonte ufficiale è <https://core.telegram.org/api/auth#test-accounts>.
5. `npm run pack`; verifica gli artefatti in `release/`; esegui `node scripts/hashes.mjs` per `SHA256SUMS.txt`.
6. Installa su VM Windows 10 e 11 pulite: SmartScreen, consenso/rifiuto WinFsp, form credenziali senza chiave, login QR e telefono, montaggio, copia/lettura/**eliminazione completa (Unità, multiselezione, dettagli, Trasferimenti, Esplora file `Canc`)**, lista in tempo reale, «Cerca modifiche ora», anteprime/streaming a freddo, cifratura attiva/**export chiave con Salva con nome**, **prompt passphrase all'avvio con caveau bloccato**, **Cancella registro e cronologia**, space API `limitBytes: null`, concorrenza e limite velocità reali, interfaccia spazio usato, tray/uscita, aggiornamento dalla 1.0.0/1.0.1/1.0.2, prompt di mantenimento dati in disinstallazione.
7. Esegui la prova guidata su due PC ([PROVA_DUE_PC.md](PROVA_DUE_PC.md)) con la portable; annota tempi di propagazione, comportamento dei conflitti e rimozione sicura della seconda sessione.
8. Rigenera i PDF (`node scripts/make-manuals.mjs`) e aggiorna `docs/screenshots/` (le immagini devono riflettere l'interfaccia attuale; la documentazione usa gli stessi nomi file). Il banner GitHub tracciato è `docs/screenshots/github-banner.png` (1280×640).
9. Verifica che la schermata Informazioni apra tutti i documenti inclusi e che l'avviso WinFsp sia raggiungibile; verifica che l'installer escluda `dist/tests` e che `app.asar` non contenga file di test.
10. Pubblica `SHA256SUMS.txt` e le note di release; aggiorna lo stato nel README e le prove in `docs/TEST_REPORT_1.1.0.md`.
11. Registra il report licenze finale (`pnpm licenses list --prod` → `artifacts/licenses.json`) e conferma l'assenza di codice GPL/AGPL e di nuove dipendenze 1.1.0. Esegui anche `node scripts/add-spdx.mjs` e conferma che ogni file sorgente idoneo abbia l'header SPDX MIT prima della pubblicazione.

### 13. Lacune / follow-up noti

- **Il Test DC di Telegram è bloccato al passaggio di accesso al test DC** (non dall'app): `auth.sendCode` riesce, l'accesso restituisce `PHONE_CODE_INVALID`. I tentativi hanno coperto DC2 `149.154.167.40`, DC1 `149.154.175.10` mentre DC3 non è stato eseguito (harness pronto; indirizzo noto `149.154.175.117`); l'unica fonte ufficiale consultata è <https://core.telegram.org/api/auth#test-accounts>. Per sbloccare serve un account di test pre-registrato o credenziali di test dal pannello my.telegram.org.
- **Non eseguiti / non autorizzati:** la prova guidata su due PC ([PROVA_DUE_PC.md](PROVA_DUE_PC.md)) **non è stata eseguita** (nessun consenso; solo guida); il test reale della sincronizzazione in sola lettura **non è stato autorizzato** (solo test automatici). Cifratura e caveau sono stati verificati solo sull'istanza isolata `--local-test` (**5/5**: attivazione, blocco dopo riavvio, prompt all'avvio, sblocco, montaggio). Il logout/relogin reale della 1.0.2 (eseguito due volte, 15/15 controlli) **non è stato ripetuto** per la 1.1.0: la prova reale di eliminazione ha usato la sessione esistente, senza logout/login.
- Le misure a freddo di anteprime/streaming dipendono dalla cache thumbnail/WIC di Windows, dall'account e dalla rete; sono documentati solo i numeri VLC finali (sul PC di prova non è installato un lettore predefinito; il PDF non ha provider di anteprime Windows, `0x8004B200`).
- Binari non firmati e nessun auto-update: gli avvisi SmartScreen sono previsti.
- Electron fuses non personalizzate: build predefinita.
- File multi-GB e propagazione multi-PC meritano comunque nuove prove con account/rete del proprietario.
- L'MSI WinFsp è GPLv3 con eccezione FLOSS e resta un componente esterno; non collegarne il codice. Il resto dell'albero incluso è permissivo.
