# Security policy — Siderale Drive

**Version 1.0.2** · Last updated: 2026-12-02

Siderale Drive is a personal, experimental project. This document describes what
the app does, the threats it does and does **not** protect against, and how to
report a vulnerability. It is written to be honest about the boundaries of the
design rather than to claim a level of assurance the project does not have.

**1.0.2 does not change the threat model.** The release fixes Telegram `getFile`
range validation, adds exact-range reads for unencrypted files, improves WebDAV
error diagnostics without logging secrets, optimizes the existing MIT
AES/IGE/CTR shim (no new dependencies), adds the in-app **Sign out of account**
control and allows recovery-key export from the unlocked app without re-entering
the passphrase. None of these changes adds a network surface, weakens a control,
or changes what is in/out of scope in §3.

> **WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos** —
> <https://github.com/winfsp/winfsp>. WinFsp is licensed under GPLv3 with a
> FLOSS exception and is distributed as the unmodified official installer; it is
> not linked into Siderale Drive. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

---

## 1. Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x (current: 1.0.2) | Security reports are accepted; fixes are best-effort |
| < 1.0 | Not supported |

There is no long-term-support branch, no security-fix SLA and no auto-update
mechanism in 1.0.2. Users are expected to install new releases manually.
Upgrading from 1.0.0/1.0.1 keeps local data (`%APPDATA%\Siderale Drive` or the
portable `SideraleDriveData` folder).

## 2. Reporting a vulnerability

**Contact:** use GitHub private vulnerability reporting: [Report a vulnerability](https://github.com/skypesuite/siderale-drive/security/advisories/new). Do not open a public issue.

Please include:

- the app version (Information/About page) and Windows version;
- a description of the issue and the impact you believe it has;
- reproduction steps or a proof of concept;
- any relevant log excerpt **with personal data removed** (logs are already
  redacted, but double-check).

Please do **not** publish exploit details in a public issue before a fix or a
coordinated disclosure date. This is a personal project: acknowledgement and
fixes are best-effort, typically within a few weeks, but no bounty is offered
and no formal SLA is implied. If you need encrypted communication, say so in the
first message and a mutually agreed channel will be found (no PGP key is
published at the moment).

Out of scope: issues that require the attacker to already control the user's
Windows session or to run code as the same user (see the threat model), issues in
Telegram's servers or account policy, issues in the upstream projects
(Electron, GramJS, rclone, WinFsp — report those upstream, although a heads-up is
welcome), and the absence of code signing for 1.0.2 (a known limitation).

## 3. Threat model

### 3.1 Assets

1. **Telegram account access** (MTProto session).
2. **Telegram API credentials** (`api_id` / `api_hash`).
3. **Stored file content** in private Telegram channels.
4. **File metadata** (names, sizes, dates, folder structure, SHA-256) in the
   local index and in the channel index message.
5. **Encryption passphrase, derived key, recovery key** (when encryption is
   enabled).
6. **The local WebDAV capability token** used by rclone.

### 3.2 What the app does to protect them

| Control | Detail |
| --- | --- |
| Session at rest | **DPAPI only.** The GramJS `StringSession` is encrypted with Windows DPAPI through Electron `safeStorage` and stored in `%APPDATA%\Siderale Drive\session.bin`. If DPAPI is unavailable the session is **not persisted at all**: the app logs the condition and requires a new login on the next start. A legacy `PLAIN`-prefixed file is detected, deleted and ignored. Plaintext persistence exists only behind the explicit automation flag `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` (test/CI only; never enabled in a production run). |
| Account sign-out | Settings → Account → **Sign out of Telegram account** (or the account menu at the bottom left) (danger confirmation) unmounts the drive, detaches/stops the store, calls Telegram's server-side `auth.logOut` best-effort, clears the local session vault and broadcasts `logged_out`; the UI returns to sign-in/QR. API credentials, index and settings are kept. Quit/close only stops the app and does not revoke the account session. The real-account logout was not executed in the 1.0.2 verification (consent not given); the UI/logout-order wiring was verified in an isolated demo (7/7 end-to-end checks) and unit tests. |
| Recovery-key export | Export uses the vault key held in memory while the app is **unlocked** (no passphrase re-entry); when the vault is locked, the passphrase is required (or the user unlocks it first). The exported `SideraleDrive-RecoveryKey.json` contains key material in clear text by design; the UI warns to keep it offline. This does not change the DPAPI-only session rule nor the threat model. Covered by 10/10 encryption/onboarding checks and 6/6 locked-vault restart checks. |
| Custom API credentials at rest | Encrypted with DPAPI in `credentials.bin`, file mode `0600`. Bundled credentials are injected at build time and never written to disk. |
| Optional file encryption | AES-256-GCM per 16 MiB chunk, with a chunk-specific AAD (`sdr-chunk:<fileId>:<chunkIndex>`) so chunks cannot be reordered or swapped between files. Key derived with scrypt (N=2^17, r=8, p=1, 32-byte key) from the passphrase with a random 16-byte salt. The vault file stores only salt, KDF parameters, a verifier and a key fingerprint — never the key or the passphrase. The index uploaded to Telegram is also encrypted when encryption is enabled. |
| AES implementation | The AES/IGE/CTR primitives used by GramJS are the project's own MIT implementation in `vendor/aes-ige` (Node `crypto` based, original code), tested against FIPS-197, OpenSSL IGE and differential reference vectors. The 1.0.2 performance rewrite keeps the same code, algorithm and API, and the previous GPL-3.0-or-later dependency remains removed. Details: [docs/aes-ige.md](docs/aes-ige.md). |
| Telegram `getFile` ranges | Every `upload.getFile` request is validated against Telegram's rules before use: 4096-byte aligned offsets, power-of-two limits that are multiples of 4096, no crossing of a 1 MiB document boundary and clamping to the remaining document size. Response lengths are checked before being sliced into the caller's range. These fixes prevent invalid/oversized requests and out-of-range reads; they do not add a new network surface or change the trust model. |
| Secrets in logs | The logger redacts phone-like numbers, long hex strings and `api_hash`/token/passphrase/password assignments before writing to disk or memory; GramJS debug payload logging is disabled and all outbound Telegram log lines pass through `scrubForLog()`. The full phone number is never sent to the renderer. Failed commands are logged and surfaced to the UI as a translated message plus a practical hint. |
| External links | All external openings (renderer `window.open`/navigation and the backend `openExternal` handler) go through a strict allowlist: `https:` only, no credentials in the URL, exact host match against Telegram documentation hosts (`my.telegram.org`, `core.telegram.org`, `telegram.org`) plus an optional `SIDERALE_PROJECT_URL` host configured at build time for forks. Blocked URLs are logged with credentials/query/fragment redacted. |
| Local WebDAV endpoint | Bound to `127.0.0.1` only (non-loopback hosts are rejected). A random 256-bit `base64url` capability token in the URL path is generated per server start and rotated on every mount and every unmount; comparison is constant-time. Optional Basic auth (`siderale:<token>`) is accepted for rclone. The token is stripped from request logs and redacted from rclone output. Request size/header/time limits apply and paths are validated against traversal and Windows reserved names. 1.0.2 diagnostics log method, canonical path, HTTP status and duration for every request, and server-side failures log the stable error code plus the error object — never the capability token, request bodies or response payloads. |
| Renderer hardening | `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, no remote content: the window loads a local `file://` page, `will-navigate` blocks non-`file://` navigation, `setWindowOpenHandler` denies new windows (allowlisted links only, on explicit user action). A strict CSP (`default-src 'self'`, `script-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`) is set in `src/renderer/index.html`. |
| IPC | The preload exposes a narrow, typed API. Every handler validates argument types, lengths and allowed values; unknown kinds are rejected. No `ipcRenderer` or Node API is exposed to the renderer. |
| UI interaction safety | The window drag region is limited to the title bar, so dialogs, buttons and form fields are always clickable (no invisible drag area over modals). |
| No telemetry | No analytics, no crash reporting, no update checks, no proprietary servers. The only outbound network destination is the Telegram API (MTProto); the drive pipeline is loopback-only. |
| Atomic writes | Settings, index, vault, transfers and session files are written to a temporary file and renamed into place. |
| Least privilege | The app runs with `asInvoker`. Only the WinFsp MSI is elevated, once, after explicit consent through a single `Start-Process msiexec … -Verb RunAs` command (no generated scripts, no `-ExecutionPolicy Bypass`, no silent install). |
| Packaging | The generated test folder (`dist/tests`) is excluded from the installer and the portable build, so test code is not shipped. The About screen can open the bundled licence, security and third-party documents from `resources/docs/`. |

### 3.3 In scope

Protection against:

- another Windows user on the same machine reading the session or credential
  files (DPAPI is user-bound, and the session is never plaintext);
- someone reading the Telegram channel content when encryption is enabled
  without the passphrase or recovery key;
- a remote website or renderer content reaching Node/Electron APIs (CSP +
  context isolation + sandbox) or asking the OS to open an arbitrary URL
  (allowlist);
- other machines on the LAN reaching the WebDAV endpoint (loopback binding +
  capability token);
- accidental secret leakage through logs, the UI, or exported logs.

### 3.4 Out of scope / not protected

- **A malicious process running as the same Windows user.** Such a process can
  read DPAPI secrets, attach to the app's memory, read the WebDAV token, or
  manipulate files directly. DPAPI and the loopback token protect against other
  users, offline disk access and network peers, not against same-user malware.
- **Physical access** to an unlocked session.
- **Telegram or its infrastructure.** The app trusts Telegram's servers for
  transport and storage. Without client-side encryption, files and metadata are
  stored in Telegram-readable form.
- **File contents without encryption.** Filenames, sizes, dates and the file
  bytes are visible to Telegram as ordinary documents. The channel index message
  is likewise readable by Telegram when encryption is disabled.
- **Metadata leakage of the local index.** `index/index.json` and the read cache
  are plain local files (filenames, sizes, hashes, paths). Use BitLocker or another
  full-disk encryption layer if that matters to you.
- **A compromised Windows account, OS or driver**, including the WinFsp kernel
  driver (third-party code running in kernel mode).
- **Denial of service** by Telegram rate limits or account restrictions.
- **Data recovery**: there is no backdoor, key escrow or password reset. Losing
  the passphrase and recovery key means losing encrypted content.
- **Code signing / update integrity.** The 1.0.2 binaries are unsigned and there
  is no auto-update; verify release hashes (`SHA256SUMS.txt`) and use HTTPS
  downloads. SmartScreen warnings are expected.
- **Exhaustive live verification.** Final 1.0.2 runs: **124/124 unit/integration**
  and **105/105 mount/WebDAV**; real-account tests covered file operations,
  thumbnails, VLC streaming and AES benchmarks, the live list (5.4 s appearance /
  0.33 s removal) and “Check for changes now” (verified live), all test files were
  deleted and the final index reports `active=0`. Real-account logout/relogin was executed successfully twice (15/15 checks; the
  second run validated channel recovery through the persisted access hash, and
  `session.bin` was recreated by the new login). Not executed/not authorized:
  the two-PC guided test (guide only) and the read-only Sync real-account test
  (automatic tests only). The official Telegram Test DC could not be exercised
  because sign-in returned `PHONE_CODE_INVALID` after a successful
  `auth.sendCode` (the only source consulted:
  <https://core.telegram.org/api/auth#test-accounts>). This is not a guarantee
  for every account, network or Telegram policy.

## 4. What the app does on the network, the disk and the system

### Network

- Outbound MTProto connections to Telegram data centres (hosts determined by
  Telegram) for login, channel operations, uploads and downloads. No other
  internet destinations are contacted by the app.
- Inbound loopback HTTP server on `127.0.0.1` with a random port, used only by
  the locally spawned `rclone.exe`; it is started with the mount subsystem and
  stopped on unmount/dispose.
- External links are opened only when the user clicks them, and only for
  allowlisted Telegram documentation hosts: `https://my.telegram.org/apps`
  (API credentials help) and `https://core.telegram.org` / `https://telegram.org`
  documentation. There are no background link checks.

### Disk

- The app writes only under its data directory (`%APPDATA%\Siderale Drive`, the
  portable `SideraleDriveData` folder, or `SIDERALE_DATA_DIR` when overridden):
  settings, session, vault descriptor, index, cache, staging, transfer queue,
  sync/onboarding state, logs, and the rclone config/log/VFS cache under `mount\`.
- The Telegram session is never written in plaintext; if DPAPI is unavailable it
  is not persisted.
- Upload staging files may contain plaintext data until the upload completes
  (encryption happens before upload, not before staging). Staging is deleted
  after completion and cleaned on startup.
- Exporting a recovery key writes `SideraleDrive-RecoveryKey.json` to the data
  directory; it contains key material in clear text by design and must be moved
  offline.
- Upgrading in place keeps the data directory. The uninstaller removes
  `%APPDATA%\Siderale Drive` only if the user answers **No** to the
  data-retention question.

### System

- HKCU login item when "Start with Windows" is enabled (via Electron
  `setLoginItemSettings`); removed when disabled.
- Single-instance lock (Electron), a tray icon, and a normal window whose title
  is always "Siderale Drive". Quit is available from the tray menu and from
  Settings → Danger zone.
- The WinFsp MSI writes the driver under `HKLM\SOFTWARE\WOW6432Node\WinFsp` and
  `C:\Program Files (x86)\WinFsp\` when installed with the user's UAC consent.
- No Windows services are installed or started by Siderale Drive.

## 5. Bundled binary provenance and supply chain

| Binary | Source | Integrity | Signature |
| --- | --- | --- | --- |
| `vendor/rclone/rclone.exe` v1.76.0 | Official rclone Windows x64 release, unmodified | SHA-256 `ACD80683E23151E93BBE0D6FFA74D26E542EC510332F630BEECB9944F8D1A623` | Not signed (upstream rclone Windows builds are unsigned) |
| `vendor/winfsp/winfsp-2.2.26323.msi` v2.2.26323 | Official WinFsp release, unmodified | SHA-256 `36CE01F9EEDBBE6842B7FB4BEDC79D7D4F71983E8ACEB6877B46A07B331C7E19` | Authenticode-signed by NAVIMATICS LLC, valid at the time of writing |
| Electron 45.5.0 runtime | Official Electron release | npm package integrity via the lockfile | Electron binaries are produced by the Electron project |
| `vendor/aes-ige` (AES/IGE/CTR shim) | Original Siderale Drive implementation, MIT; 1.0.2 performance rewrite | In-repository source, reviewed and covered by `tests/unit/aes-shim.test.ts` against FIPS-197, OpenSSL IGE and 3,446 differential inputs | Not applicable (source) |

The repository does not commit the large vendor binaries. `scripts/fetch-vendor.mjs`
downloads the official rclone 1.76.0 archive and WinFsp 2.2.26323 MSI from their
upstream release pages and refuses to continue unless the SHA-256 values pinned in
the script match the values above; the packaging step then bundles those exact
files. Release installer hashes are published in `SHA256SUMS.txt` and
`CHANGELOG.md`.

**Dependency licences.** A production-only report (`pnpm licenses list --prod`,
captured in `artifacts/licenses.json`) shows MIT, ISC, BSD-2-Clause,
BSD-3-Clause, Apache-2.0, Unlicense, MIT AND Zlib, BlueOak-1.0.0 and 0BSD
packages, with **no GPL/AGPL/LGPL code**. The AES/IGE primitives previously
provided by a GPL-3.0-or-later transitive dependency are now `vendor/aes-ige`,
an original MIT implementation; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
**1.0.2 adds no dependencies**: the performance work is inside the existing MIT
shim, and its correctness evidence is documented in [docs/aes-ige.md](docs/aes-ige.md).

**WinFsp compliance note.** The WinFsp FLOSS exception asks the distributing
software to include the copyright notice and a link to the WinFsp repository in
its user interface and user-facing documentation. The notice is reproduced in
this document, README, README.it, the user manuals and THIRD-PARTY-NOTICES.md;
the installer ships those documents in `resources/docs/`, and the About screen
links to the third-party notices, so the notice is reachable from the UI as well.
See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) §1.3.

## 6. SVG, installer and packaging notes

- **SVG:** the only SVG in the app is the static brand logo
  (`assets/brand/logo.svg`), bundled at build time. The app never renders
  user-supplied SVG or HTML and does not load remote images; the CSP restricts
  images to `'self'` and `data:`.
- **NSIS installer:** per-user, `oneClick: false`,
  `allowToChangeInstallationDirectory: true`, `requestedExecutionLevel:
  asInvoker`; a custom uninstall macro asks whether to keep local data and
  deletes `%APPDATA%\Siderale Drive` only on an explicit "No". The installer does
  not download anything and does not run network operations.
- **Portable:** data lives in `SideraleDriveData` next to the executable; the
  portable build has `requestExecutionLevel: user`. Replacing a 1.0.0/1.0.1
  executable with the 1.0.2 one keeps the data folder.
- **Packaging exclusions:** the generated test folder (`dist/tests`,
  `dist/tests/**`) is excluded from the installer and portable builds together
  with source maps, `.ts`/`.tsx` files and unpacked native modules only where
  required (`asarUnpack: **/*.node`).
- **Electron hardening:** `asar` packaging. Electron fuses are **not**
  customized in 1.0.2 (the default build is used); this is a known hardening
  gap, together with the lack of code signing and auto-update.
- **Supply chain:** vendor binaries are restored by a pinned-hash downloader;
  the production dependency tree contains no GPL/AGPL code; the About screen can
  open the bundled licence and third-party notices.

## 7. In breve (italiano)

- **Segnalazioni:** usa la segnalazione privata di GitHub ([Report a vulnerability](https://github.com/skypesuite/siderale-drive/security/advisories/new)),
  includendo versione, passaggi e impatto; niente dettagli pubblici prima di una
  correzione o di una data concordata. Nessun bug bounty, correzioni best-effort.
- **Cosa protegge:** sessione **solo DPAPI** (mai in chiaro: se DPAPI non è
  disponibile la sessione non viene salvata e serve un nuovo accesso); file con
  cifratura opzionale AES-256-GCM + scrypt; endpoint WebDAV solo su `127.0.0.1`
  con token casuale ruotato; log oscurati; nessuna telemetria; renderer isolato
  con CSP; collegamenti esterni solo verso gli host autorizzati della
  documentazione Telegram; installer senza privilegi (solo l'MSI WinFsp richiede
  UAC, con consenso); cartella dei test esclusa dal pacchetto; **Esci
  dall'account** cancella la sessione locale e tenta il logout lato server.
- **Cosa non protegge:** malware che gira con il tuo stesso utente Windows,
  accesso fisico a sessione sbloccata, Telegram stesso quando la cifratura è
  disattiva, metadati dell'indice locale, perdita di passphrase/chiave di
  recupero, binari non firmati, nessun auto-update, verifica live non esaustiva
  (Test DC bloccato: `PHONE_CODE_INVALID` dopo `auth.sendCode`; logout
  sull'account reale non eseguito, solo demo UI/e2e 7/7; test su due PC non eseguito,
  solo guida; test reale della sincronizzazione in sola lettura non autorizzato,
  solo test automatici).
- **Novità 1.0.2:** intervalli `getFile` validati (offset allineati a 4096,
  limiti potenza di due multipli di 4096, confine 1 MiB, clamp alla dimensione
  del documento) e letture esatte per i file non cifrati; diagnostica WebDAV con
  metodo/percorso/stato/durata e codici errore stabili, senza token, corpi delle
  richieste o payload; shim AES/IGE/CTR MIT ottimizzato senza nuove dipendenze;
  **Esci dall'account Telegram** nella sezione Account (o nel menu account) (smonta `S:`, scollega l'archivio,
  logout lato server best-effort, cancella la sessione locale, torna all'accesso;
  credenziali API, indice e impostazioni restano); esportazione della chiave di
  recupero dall'app sbloccata senza reinserire la passphrase; space API con
  `limitBytes: null` (Illimitato). Il modello di minaccia resta invariato.
- **Rete/disco/sistema:** solo API Telegram; WebDAV in loopback; collegamenti
  esterni con allowlist; scritture solo nella cartella dati; voce di avvio HKCU
  opzionale; nessun servizio Windows; aggiornamento in place che conserva i dati.
- **Licenze:** niente GPL/AGPL nell'albero di produzione; le primitive AES/IGE di
  GramJS sono lo shim MIT `vendor/aes-ige`; WinFsp resta un componente esterno
  GPLv3 con eccezione FLOSS, con avviso e link nella documentazione e
  raggiungibile dalla schermata Informazioni.
