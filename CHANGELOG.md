# Changelog

All notable changes to Siderale Drive are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-03

Completion and privacy release on top of 1.0.2. It closes the biggest functional
gap of the previous versions (complete, visible deletion) and tightens what the
app writes to disk. Upgrading from 1.0.2 keeps the local data in
`%APPDATA%\Siderale Drive` (installed) or `SideraleDriveData` (portable); existing
old log files are removed at first start (the new log format is anonymous) and a legacy recovery-key file found in
the data folder is reported and can be removed.

### Added

- **Complete deletion from the Drive page.** The 1.1.0 UI adds a **Delete** action
  on the file/folder row, in the row menu, in the details panel and on
  **multi-selection** (`window.siderale.drive.remove(paths[])` → `{removed, pending}`).
  A confirmation dialog shows the name, the number of selected items and the total
  size, and states that the deletion is **permanent** (no trash).
- **Deletion from Explorer.** The WebDAV `DELETE` path now goes through the same
  complete-deletion flow, so deleting with `Del` in Explorer has the same
  guarantees and confirmations as the in-app action.
- **Pending deletion state and persistent retries.** If Telegram cannot delete the
  messages immediately (offline, flood-wait, transient error) the deletion stays
  **pending**: the UI shows a banner with the pending count and the last error
  (`window.siderale.drive.deletionState()` → `{pending, lastError}`) and a
  persistent retry queue (unlimited attempts, surviving app restarts) finishes
  the job automatically when the connection allows. The file is already removed
  from the index and hidden from the drive while the cleanup is pending.
- **Delete in Transfers.** A new **Actions** column on the Transfers page:
  **Delete** on a completed transfer permanently deletes the archived file and
  removes the history entry; on an in-progress or queued transfer the action
  becomes **Cancel and delete** (stops the transfer, deletes the already uploaded
  parts and removes the entry). API: `window.siderale.transfers.delete(id)`.
  **Clear completed** is unchanged.
- **“Clear log and history”** in Settings → Security
  (`window.siderale.logs.clearAll()`): removes the local log and the transfer
  history in one confirmed action, in addition to the per-page clear/export
  actions.
- **Privacy: anonymous logs.** The logger no longer writes file names or paths;
  entries keep the operation, error code, status and duration only, and legacy
  log files are wiped on the first 1.1.0 start.
- **Privacy: anonymous tombstones.** Index tombstones no longer store name, size
  or hash: they keep only what is needed to propagate a deletion to the other
  PCs, and they are cleaned up after 7 days instead of being kept
  forever (the previous index of the test account still had 14 historical
  tombstones with data).
- **Local cleanup on deletion.** The read cache, the upload staging area and the
  transfer history of the deleted file are cleaned as part of the deletion, so the
  local disk does not retain a copy.
- **Recovery-key export to a chosen path.** **Export recovery key** opens the
  native **Save as** dialog and writes the JSON file where the user chooses (for
  example a USB stick); the user-facing export **never** writes into the app data
  folder. The app warns that the file must be kept offline, and an old
  recovery-key file found in the data folder is reported and the user is offered
  to remove it.
- **SPDX MIT headers.** Source files carry `SPDX-License-Identifier: MIT` and the
  copyright line (ambient `.d.ts`/minified files excluded by the header script;
  one developer-only script was still missing its header at freeze —
  an internal script).
- **Passphrase prompt at startup.** When encryption is enabled but the vault is
  locked, the app asks for the passphrase at startup (before mounting the drive or
  reading encrypted files) instead of failing later with `E_VAULT_LOCKED`.
- **Legal/citation files.** New `NOTICE`, `AUTHORS`, `CITATION.cff` and
  `.zenodo.json` (version 1.1.0, MIT, author Ismaele Ballarin, placeholder
  repository/DOI to be completed at publication) and a new
  `docs/COME_E_STATO_COSTRUITO.md` with the project history 1.0.0 → 1.1.0, the
  defects found/fixed, the architecture and the clean-room/licence/security/
  privacy decisions.
- **New documentation and tests for 1.1.0:** README.md and README.it.md rewritten
  as a simple GitHub landing page (cover, child-level explanation, install,
  `api_id`, QR, usage, encryption, deletion, multi-PC, privacy, FAQ, citation,
  placeholders for GitHub/YouTube), manuals 1.1.0 (IT/EN), FAQ and
  responsible-use notice updated; unit tests for the deletion engine, pending/
  retry queue, anonymous logs/tombstones, UI wiring, recovery export and the
  session policy.

### Changed

- **Deletion is a first-class feature** instead of an asynchronous side effect:
  it has UI entry points, confirmations, a visible state, retries and local
  cleanup. Deleting a folder is recursive, as when you delete a folder in
  Windows: the files inside it are removed from the index and their Telegram
  messages are queued for deletion.
- **Transfers page** has the new Actions column; the wording of the destructive
  confirmations is shared between Drive and Transfers.
- **Settings → Security** now groups encryption, recovery-key export (native save
  dialog) and **Clear log and history**.
- **Manual test status is reported honestly in the manuals:** deletion was tested
  by the owner on a real account; encryption/vault were verified only in an
  isolated `--local-test` instance (mock storage), not on the real account; the
  real two-PC test was not executed on a second PC; the official Telegram Test DC
  remains blocked at the test-sign-in step.
- **README** is now a simplified landing page (cover image, plain-language
  explanation, "when not to use it", step-by-step installation, `api_id` creation
  without real keys, QR, everyday use, encryption, deletion, multi-PC, privacy,
  responsible use, citation, placeholders for GitHub/YouTube links). The English
  and Italian versions are mirrors; the complete manuals remain in `docs/`.

### Fixed

- **Deletion could not be retried or observed** after a transient Telegram error:
  the local entry disappeared but the remote cleanup could stall silently. 1.1.0
  persists the deletion, shows the pending state and retries until it succeeds.
- **The local disk could keep a copy** of a deleted file in the read cache, in the
  staging area or in the transfer history. The complete-deletion flow cleans all
  three.
- **Logs and tombstones kept identifying data** (file names/paths, tombstone
  hashes and sizes). They are anonymous from 1.1.0 and old log files are removed.
- **A locked vault was discovered late** (on mount/read) instead of at startup:
  the app now asks for the passphrase when it starts with encryption enabled and
  a locked vault.
- **The recovery-key export always wrote into the app data folder**, making it
  easy to leave the key on the protected PC; the export now lets the user choose
  the destination (e.g. USB) and warns about offline storage.
- **The production build still compiled the plaintext-session fallback**
  (the compile-time flag is now forced off in production, so the fallback and its
  plaintext save/load branches are not shipped; the plaintext path remains only
  in the test bundle). The packaged `app.asar` was checked with
  `scripts/verify-no-plaintext.mjs`: **PASS** — no `SIDERALE_ALLOW_PLAINTEXT_SESSION`
  escape hatch and no plaintext session writer/reader in the bundle.
- **The Transfer page had no way to remove an entry** (finished jobs could only be
  bulk-cleared): each transfer now has an explicit Delete action with confirmation.

### Security

- **No plaintext session in production.** The session-store policy is decided at
  compile time: the plaintext fallback is compiled out of the production build and
  exists only in the test bundle. `scripts/verify-no-plaintext.mjs` on the packaged
  `app.asar` reports **PASS** (no plaintext-session marker); the check covers main,
  preload, renderer and asar.
- **Anonymous logs and tombstones:** removing names, paths, sizes and hashes from
  logs and deletion markers reduces what an attacker or a forensic copy of the
  data folder can learn about the user's files.
- **Recovery key:** export to a user-chosen offline location with a clear warning;
  a legacy copy in the data folder is detected and can be removed.
- **Deletion privacy:** pending deletions are retried without re-exposing file
  names in the UI log.

### Docs

- README.md / README.it.md rewritten (simple GitHub landing, cover image, real
  step-by-step, honest limits, placeholders for GitHub/YouTube/DOI);
  `docs/MANUALE_IT.md` and `docs/MANUAL_EN.md` updated to 1.1.0 (deletion,
  pending/retry, transfer deletion, clear log and history, anonymous logs/
  tombstones, recovery export to chosen path, startup passphrase prompt, multi-PC
  and QR, test status); `docs/FAQ.md` and `docs/USO_RESPONSABILE.md` updated;
  new `docs/COME_E_STATO_COSTRUITO.md`; `LICENSE` verified (MIT, © 2026 Ismaele
  Ballarin, brand exception), `TRADEMARK.md` updated, new `NOTICE`, `AUTHORS`,
  `CITATION.cff`, `.zenodo.json`.

### Media

- The tracked GitHub banner is `docs/screenshots/github-banner.png` (1280×640,
  copied from `release/media/github-banner-1280x640.png`) and is used as the
  README cover; the UI screenshots in `docs/screenshots/` were refreshed from the
  1.1.0 build. The final PDFs are generated separately by the lead
  (`node scripts/make-manuals.mjs`); this documentation pass generates no PDF.
  `docs/TEST_REPORT_1.1.0.md` is included and linked from the README/docs.

### Testing and limits (honest)

- **Automated tests (final, 2026-12-03):** **162/162 unit/integration**
  (`artifacts/tests-110-spdx.log`, `artifacts/tests-11-integration.log`),
  including 18 new tests on deletion/privacy, session/vault, recovery and UI
  wiring; **105/105 mount/WebDAV** (mount suite re-run by the lead for the release;
  the previous 1.0.2 run is in `artifacts/mount-final.log`).
- **End-to-end local-test deletion/privacy: 22/22** (`artifacts/e2e-110.json`):
  file deletion from the Drive page, recursive folder, multi-selection, delete
  from a completed transfer, cancel+delete an in-progress transfer, WebDAV `DELETE`
  from File Explorer, log without file names, anonymous tombstones, clean staging,
  clear log/history.
- **Real-account deletion test (done by the owner, 2026-12-03):** **3 MB uploaded**
  (3 × 1 MB files) and **all three deleted** — one from the Drive page, one from
  the Transfers page, one from File Explorer via `S:`. Telegram channel messages:
  1 base → 4 after upload → 2 after deletion; none of the 3 test files is present.
  Final state: index `active=0`, **21 anonymous tombstones**, staging clean, transfer
  history and log without names; session left active and `S:` mounted and empty.
  Total uploaded in this release: **3 MB** (within the 50 MB test limit); the test
  used the existing session (no logout/login on the real account). Evidence:
  `artifacts/real-delete-110.json`, `artifacts/real-delete-ab-110.json`,
  `artifacts/channel-before-base.json`, `channel-after-upload.json`,
  `channel-after-delete.json`.
- **Build artifacts:** `release/Siderale-Drive-Setup-1.1.0.exe` and
  `release/Siderale-Drive-Portable-1.1.0.exe` (unsigned), SHA-256 in
  `SHA256SUMS.txt` / `artifacts/SHA256SUMS.txt`. Build log and hashes:
  `artifacts/release-110.log`, `artifacts/SHA256SUMS.txt`.
- **Encryption/vault: verified only in an isolated `--local-test` instance with
  mock storage** (5/5: enable, vault locked after restart, startup passphrase
  prompt shown, unlock from the prompt, drive mounted after unlock —
  `artifacts/local-encryption-110.json`), not on the real account.
  **Real two-PC test: not executed** (no second PC consent);
  `docs/PROVA_DUE_PC.md` is a guide.
- **Full report:** [TEST_REPORT_1.1.0.md](docs/TEST_REPORT_1.1.0.md) *(published
  with the release)* with commands, logs and the complete evidence.
- **Official Telegram Test DC: blocked** at the test-sign-in step: `auth.sendCode`
  succeeds, `auth.signIn` with the reserved test numbers returns
  `PHONE_CODE_INVALID`. Only official source consulted:
  <https://core.telegram.org/api/auth#test-accounts> (numbers `99966XYYYY`, code
  `XXXXX`, X in 1..3); the harness is ready and needs a pre-registered test
  account.
- Binaries remain unsigned (SmartScreen warning), there is no auto-update, and the
  app remains Windows 10/11 x64 only.

## [1.0.2] - 2026-12-02

Performance, streaming and usability release on top of 1.0.1. No data-format
change: upgrading from 1.0.0/1.0.1 keeps `%APPDATA%\Siderale Drive` (installed)
or `SideraleDriveData` (portable) untouched.

### Added

- **Real-time Drive list.** The Drive page subscribes to debounced `drive`/
  `space` events (300 ms trailing debounce, silent reload, request-sequence
  guard, window-focus and mount/unmount refresh). Final measured: a file copied
  in Explorer appears after **5.4 s** (rclone write-back delay); a deletion
  disappears after **0.33 s**. Evidence in `artifacts/ui-verify-102.json`.
- **“Check for changes now”** on the Sync page: on-demand index sync that pulls
  the newest remote generation, merges it, pushes pending local changes and
  reports the new generation (`sync.check()` → `{ merged, generation, online }`).
  Offline-safe; distinct from “Rescan”; verified live on a real session (toast and
  generation).
- **Sign out of account** in Settings → Advanced → Danger zone (confirmation
  required): unmounts `S:`, detaches/stops the store, calls Telegram server-side
  `auth.logOut` best-effort, clears the local session and broadcasts
  `logged_out`; the UI returns to sign-in/QR while API credentials, index and
  settings are kept. Unit tests cover the logout order; UI wiring verified in an
  isolated demo (7/7 end-to-end checks). The **real-account logout/relogin was
executed successfully twice** (15/15 checks; the second run validated the
persisted channel access hash), with the test file preserved by SHA-256 and
subsequently deleted.
- **Recovery-key export from the unlocked app without re-entering the
  passphrase.** Uses the in-memory vault key; a locked vault requires the
  passphrase/unlock first. Covered by 10/10 encryption/onboarding checks and 6/6
  locked-vault restart checks.
- **Space API returns unlimited** (`limitBytes: null`); the UI keeps showing used
  bytes and **Unlimited**, with the 50 GB threshold as a responsible-use reminder.
- **Test-DC harness forces the real test-DC endpoint.** GramJS’s `testServers`
  only changes WebSocket URLs, so the harness sets the session DC explicitly via
  `SIDERALE_TEST_DC_ID` / `_ADDRESS` / `_PORT` (default DC2
  `149.154.167.40:443`) and supports test-account sign-up gated by
  `SIDERALE_TELEGRAM_TEST_DC=1` + `SIDERALE_TEST_SIGNUP=1`.
- New documentation: `docs/aes-ige.md` (shim internals, correctness evidence,
  benchmarks) and `docs/PROVA_DUE_PC.md` (guided two-PC test).

### Fixed
- **Drive channel recovery after a new login:** the channel access hash is now
  persisted in `index.json` (`meta.driveChannelAccessHash`) and resolved via
  `channels.getChannels` when Telegram's dialog list is stale after a QR login;
  fallback adopts the configured channel or creates a replacement. Unit test
  `tests/unit/channel-recovery.test.ts`.

- **Critical Telegram `getFile` range handling.** Requests now use power-of-two
  limits that are multiples of 4096 bytes, keep offsets 4096-aligned and never
  cross a 1 MiB document boundary (the API returned `LIMIT_INVALID` otherwise).
  This enables cold ranged reads, thumbnails and video streaming.
- **Exact byte ranges for unencrypted reads.** The provider fetches only the
  needed Telegram bytes instead of whole 16 MiB parts; encrypted chunks are
  still read whole because AES-GCM authenticates the full payload. Result: fast
  seek/streaming on unencrypted files.
- **Better WebDAV diagnostics.** Every request logs method, canonical path,
  status and duration; server-side failures log the stable error code and error
  (never tokens, request bodies or secrets).

### Changed

- **Optimized original MIT AES/IGE/CTR shim** (`vendor/aes-ige`): one persistent
  native ECB cipher per instance, buffer-native IGE (single output allocation,
  no per-block Buffer/word round-trips), CTR endianness fix (128/192/256-bit,
  consecutive calls like OpenSSL CTR) and a descriptive `bufferToWords`
  validation error. Measured IGE 512 KiB: **0.37 → 14.74 MB/s encrypt**
  (≈39.8×) and **0.30 → 14.82 MB/s decrypt** (≈48.9×); 16-byte AES call
  **41.5 → 1.04 µs** (≈39.9×). Correctness anchored by FIPS-197 known-answer
  vectors, published OpenSSL IGE vectors, independently generated AES-256-IGE
  vectors and **3,446 random differential inputs** compared byte-for-byte with
  the saved 1.0.1 reference. No new dependencies; the shim remains original MIT
  code and the production licence tree still contains no GPL/AGPL code.
- Real-account verification extended to cold thumbnails (JPG 74 ms, PNG 6 ms,
  MP4 8 ms after clearing the cache; Windows may cache thumbnails between runs;
  PDF has no Windows thumbnail provider on the test PC, `0x8004B200`) and VLC
  playback/seeking of a 5.5-minute 720p MP4 from `S:` (start/seek 0 s ≈5.9 s,
  seek 150 s ≈7.4 s, seek 320 s ≈6.3 s cold, including VLC start and the first
  range fetch; no default media player was installed on the test PC).
- Test status (final 1.0.2): **124/124 unit/integration** and **105/105
  mount/WebDAV** tests pass (`artifacts/tests-final.log`,
  `artifacts/mount-final.log`); real-account tests done (file operations,
  thumbnails, VLC streaming, AES benchmarks, real unencrypted ranged reads,
  exact provider ranges), all real-account test files deleted and the final index
  reports `active=0`; “Check for changes now” verified live. **Executed:** real-account logout/relogin (twice; 15/15 checks the first
  time, the second run validated channel access-hash recovery). **Not
  executed/not authorized:** the two-PC guided test (`docs/PROVA_DUE_PC.md` is a
  guide only) and the read-only Sync real-account test (automatic tests only). The official Telegram
  **Test DC** remains blocked at the test-sign-in step (`auth.sendCode` succeeds,
  sign-in returns `PHONE_CODE_INVALID` for forced DC2 `149.154.167.40`, DC1
  `149.154.175.10`; DC3 was not attempted (harness ready; known address
  `149.154.175.117`). Only
  <https://core.telegram.org/api/auth#test-accounts> was consulted: numbers
  `99966XYYYY`, code `XXXXX`, X in 1..3; unblocking needs a pre-registered test
  account/credentials). Harness is ready.

## [1.0.1] - 2026-12-02

Fix release after the first verification with a real Telegram account. No schema
or data-format change: upgrading from 1.0.0 keeps `%APPDATA%\Siderale Drive`
(installed) or `SideraleDriveData` (portable) untouched.

### Fixed

- The **real Telegram store is now attached to the drive** after login, session
  restore and reconnect, so the drive is backed by the account instead of the
  local mock store.
- The **window drag region is limited to the title bar**, so dialogs, buttons
  and form fields are always clickable.
- **Every failed command is logged and shown with a specific translated error
  and a practical hint** instead of a generic message.
- The **session is never stored in plaintext**: if Windows DPAPI is unavailable
  the session is not persisted and a new login is required; a legacy plaintext
  session file is deleted and ignored.
- **External links use a strict allowlist** (Telegram documentation hosts only,
  HTTPS, no embedded credentials); arbitrary URLs from the renderer are blocked
  and logged redacted.
- **Upload concurrency, download concurrency, speed limit and device name are
  now actually applied** (upload parallelism 1–2, download parallelism 1–4, an
  upload throughput limit, and the device name used for the Telegram session,
  which is restarted with the saved session when it changes).
- **Language consistency** across login, app, tray and titles; the window title
  is always “Siderale Drive”.
- **Quit is always available** from the tray menu (even before sign-in) and
  from Settings → Danger zone.
- The **test folder is excluded from the installer and the portable build**
  (`dist/tests`), so test code is not shipped.

### Changed

- **No fake total capacity**: Telegram does not declare a total storage quota,
  so the UI shows used bytes and **Unlimited**, without a capacity bar,
  percentage or “2 TB”/“Premium limit” wording. The 50 GB threshold is now
  described as a configurable **responsible-use reminder**, not a limit.
- The **installer now ships** `LICENSE`, `SECURITY.md`,
  `THIRD-PARTY-NOTICES.md`, `TRADEMARK.md`, `README.md`, `README.it.md` and
  `CHANGELOG.md` inside `resources/docs/`, so the About screen can open them.
- Tests and evidence are collected in `CHANGELOG.md`; 1.0.1 fixes are
  verified by the automated suites and by a Telegram test-DC run, with a light
  production-account verification by the owner.

### Removed

- The **GPL-3.0-or-later `@cryptography/aes` dependency**. GramJS now resolves
  via a `pnpm-workspace.yaml` override to `vendor/aes-ige`, an original
  MIT-licensed AES/IGE/CTR implementation by the project, tested against
  reference vectors (`tests/unit/aes-shim.test.ts`,
  `tests/fixtures/aes-oracle-vectors.json`). The production dependency tree no
  longer contains GPL/AGPL code.

## [1.0.0] - 2026-12-01

First public version. A personal, experimental Windows drive backed by private
Telegram channels.

### Added

- Windows drive letter (default `S:`, `E:`–`Z:`) mounted through a loopback
  WebDAV server, the bundled official rclone 1.76.0, and WinFsp 2.2.26323
  (installed separately, only after explicit consent and UAC).
- Storage engine: local index (folders, files, sizes, dates, SHA-256, chunk
  references), transparent 16 MiB chunking into Telegram messages, ranged reads,
  bounded read cache, upload staging, resumable uploads and asynchronous
  deletion of Telegram messages.
- Automatic private storage channel (`Siderale Drive`) with an `about` marker;
  optional dedicated channel per top-level folder.
- Multi-device index: local index plus a generation-based copy in the drive
  channel, periodic polling/upload, version-based merge, tombstones, and name
  conflicts preserved by renaming the losing copy with `(conflitto <date>)`.
- Optional client-side encryption: AES-256-GCM per chunk with AAD, scrypt KDF
  (N=2^17, r=8, p=1), password-verifier vault, encrypted index payload, recovery
  key export/import, and refusal to disable encryption while encrypted files
  exist.
- Telegram login: QR code (primary) and phone number + code + optional 2FA
  password; DPAPI-encrypted session; server-side logout; automatic reconnect
  with backoff.
- Telegram layer via GramJS 2.26.22: channel management, document uploads with
  flood-wait retries, 512 KiB ranged downloads with 4096-byte alignment,
  cross-DC handling, file-reference refresh, index messages, read-only sync
  enumeration.
- API credentials: injected at build time from `.env.local`/environment
  (gitignored) or entered by the user in Settings → Advanced (DPAPI-encrypted).
- User interface (React 19): login, drive browser with details panel, transfers,
  sync, settings, logs, about, onboarding, tray menu, status bar, Italian and
  English dictionaries with parity tests.
- Settings: language (auto/it/en), drive letter, auto-mount, start with Windows,
  minimize to tray, device name, cache size, staging size, upload/download
  concurrency, speed limit, space warning threshold, channel title, top-level
  channels, encryption, API credentials.
- Logging: in-memory and daily files, secret redaction, log export and clear.
- Packaging: per-user NSIS installer and portable executable (unsigned, Windows
  x64), uninstall prompt to keep or remove local data.
- Documentation: README (EN/IT), user manual (IT/EN), install guide, developer
  guide, FAQ, responsible-use notice, security policy, third-party notices,
  trademark policy, Telegram layer and mount architecture notes.
- Tests: unit/integration suites (crypto, chunking, index, conflict merge,
  engine with mock Telegram store, Telegram pure helpers, i18n parity) and mount
  suites (WebDAV protocol/security, real rclone integration, WinFsp detection
  and result mapping, mount manager).

### Known limitations

- Live Telegram behaviour has **not yet been validated with a real Telegram
  account** (no API credentials/test account were available during development):
  login, channel creation, upload, ranged download, index generations and
  deletion are covered only by mock/local-test runs and unit tests.
- The 1.0.0 build from this source tree was produced **without a bundled API
  key**; the login screen shows the missing-key notice.
- The login notice suggests Settings → Advanced for custom credentials, but
  Settings is only reachable after login, so a keyless build cannot be used for
  the first sign-in.
- Windows only (10/11 x64). WinFsp is required to mount the drive letter.
- Telegram file limits per message: 2000 MiB free / 4000 MiB Premium; the app
  chunks automatically (1.9/3.9 GiB safety margin per chunk).
- No formal Telegram storage quota: the 50 GiB warning is a self-imposed soft
  threshold (configurable); the UI uses a 2 TB reference ceiling.
- Modification/creation times shown by Explorer may be approximate.
- No thumbnail pre-generation; Explorer generates thumbnails by streaming.
- Writes are staged and uploaded on close; very large files need free local
  disk space in the staging area.
- Single-writer semantics; concurrent multi-device edits produce conflict
  copies, not content merges.
- Encrypted files cannot be previewed in the Telegram app; losing the passphrase
  and recovery key means losing the data.
- Binaries are unsigned (SmartScreen warning) and there is no auto-update.
- Some settings are stored but not applied in 1.0.0: transfer concurrency,
  speed limit and the device-name label.
- No code signing; Electron fuses are not customized in 1.0.0.
- The About screen does not yet show the WinFsp copyright notice required by the
  WinFsp FLOSS exception; the notice is present in the user-facing documentation.
- `LICENSE`, `THIRD-PARTY-NOTICES.md` and `SECURITY.md` live at the repository
  root, while the About screen looks for them under `resources/docs/`; packaged
  About links for those documents fall back to opening the data folder.
- `@cryptography/aes` (transitive dependency of GramJS) is licensed
  GPL-3.0-or-later and is included in the bundle; review before public binary
  distribution.
- `package.json` declares `typecheck`, `hashes` and `verify` scripts whose
  implementation files are not present in this snapshot.
- `.gitignore` ignores any `screenshots/` directory, including
  `docs/screenshots/` used by the documentation.
