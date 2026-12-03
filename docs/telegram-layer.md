# Telegram layer (MTProto via GramJS)

Status (1.0.2): implemented and covered by unit tests for the pure logic and by
the engine/mount suites. 1.0.2 fixes Telegram `getFile` range handling (offset
alignment, power-of-two limits, 1 MiB boundary rule) and adds exact byte-range
reads for unencrypted files; it also forces the real test-DC endpoint in the
Test-DC harness. Real-account tests were performed by the owner (file
operations, thumbnails, VLC streaming, AES benchmarks); all real-account test
files were deleted and the final index reports `active=0`. Final automated counts:
**124/124 unit/integration** and **105/105 mount/WebDAV**. The read-only Sync
real-account test was **not authorized** (automatic tests only) and real-account
logout was **not executed** (consent not given; UI e2e 7/7). The official
**Test DC** is currently blocked at the test-sign-in step:
`auth.sendCode` succeeds but sign-in
with the reserved test numbers returns `PHONE_CODE_INVALID` (details in “How to
test…” below; only <https://core.telegram.org/api/auth#test-accounts> was
consulted). Full evidence, commands and remaining limits are in
`CHANGELOG.md` and `artifacts/`. The code compiles against the installed
`telegram@2.26.22` typings and the main bundle stays green.

## Files

| File | Role |
| --- | --- |
| `src/main/services/telegram/contract.ts` | Interfaces shared with the rest of the app (`TelegramService`, `TelegramServiceOptions`, `SessionVault`, `AuthUpdate`). Owned by the app shell, not by this layer. |
| `src/main/services/telegram/helpers.ts` | Pure helpers: phone masking/normalisation, GramJS error classification, index captions, upload limits, avatar colours, log redaction. No runtime imports, fully unit-tested. |
| `src/main/services/telegram/telegram-service.ts` | `TelegramService` implementation: auth life-cycle, session vault, connection monitor, `RemoteStore` factory. |
| `src/main/services/telegram/remote-store.ts` | `TelegramRemoteStore implements RemoteStore`: channels, uploads, ranged downloads, index messages, sync media enumeration. |
| `src/main/engine/session-policy.ts` | Pure DPAPI-only session policy (testable without Electron): no plaintext fallback outside the explicit `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` test flag. |
| `src/main/engine/session-vault.ts` | `DpapiSessionVault`: DPAPI encryption; refuses to persist a plaintext session and deletes legacy `PLAIN` files. |
| `src/main/dev/telegram-dc-harness.ts` | Real-Telegram acceptance harness for the **test DCs**: forced endpoint, optional test sign-up, dedicated data directory, evidence JSON. |
| `tests/unit/telegram-helpers.test.ts` | Pure unit tests (`node:test`). |
| `tests/unit/aes-shim.test.ts` | Checks `vendor/aes-ige` (the MIT AES/IGE/CTR shim used by GramJS) against reference vectors. |

There are **no bundled API credentials** in any of these files. `api_id` and
`api_hash` only ever arrive through `TelegramServiceOptions.resolveCredentials()`
(typically backed by the DPAPI-protected credentials store, by the sign-in-screen
credentials form, or by the `SIDERALE_API_ID` / `SIDERALE_API_HASH` build-defined
values).

## Architecture

```
renderer ──IPC──> Backend (RealBackend)
                    │
                    ├─ TelegramService ──── owns ──> GramJS TelegramClient
                    │      │  auth state events        │
                    │      │  DPAPI SessionVault         ├─ StringSession (in memory + vault)
                    │      │  connection monitor         └─ MTProto (Telegram DC)
                    │      └─ remote(): TelegramRemoteStore (one per session)
                    │
                    └─ engine (chunker / transfers / index) — uses RemoteStore only
```

The engine never talks to GramJS directly: everything it needs is expressed by
`RemoteStore` (`src/main/engine/remote.ts`). This keeps Telegram-specific
details (documents, captions, flood waits) inside this directory.

## Auth flows

### QR login (primary)

1. `service.init()` resolves credentials. Missing credentials ⇒ auth phase
   `error` with `errorCode: 'E_NO_API_KEY'`; no network call is made.
2. `service.startQrLogin()`:
   - reconnects the GramJS client (automatic session key creation on first run),
   - emits `{ phase: 'qr', qrDataUrl: null, qrExpiresAt: null }`,
   - calls `client.signInUserWithQrCode({ apiId, apiHash }, { qrCode, password, onError })`.
3. The `qrCode` callback receives `{ token: Buffer, expires: number }` and:
   - converts the token to `tg://login?token=<base64url>`,
   - renders a PNG data URL with the `qrcode` package (main process, Node),
   - emits `{ phase: 'qr', qrDataUrl, qrExpiresAt: Date.now() + expires * 1000 }`.
4. GramJS calls the callback again roughly every 30 s (the token TTL). That is
   the automatic regeneration; the UI refresh button calls `startQrLogin()`
   again, which cancels the previous attempt and starts a fresh QR loop.
5. If two-step verification is enabled, GramJS invokes the `password` callback:
   the service emits `{ phase: 'password', needsPassword: true }` and waits for
   `submitPassword()`. A wrong password emits `E_PASSWORD_INVALID` and GramJS
   asks again (the service re-arms the waiter).
6. On success: the StringSession is saved to the vault, the full user is fetched
   with `client.getMe()`, `AccountInfo` is built and `phase: 'online'` is emitted.
7. `cancelLogin()` marks the flow as cancelled (the next QR callback throws an
   internal `AuthAbortedError` which unwinds GramJS' loop), rejects a pending
   password waiter, cancels a pending phone code server-side (`auth.cancelCode`)
   and disconnects the client so the loop stops promptly. The method never
   blocks on the network for more than a few seconds.

### Phone code login (fallback)

- `submitPhone(phone)`: normalises to E.164-ish (`+` + 7..15 digits; invalid
  format is rejected locally with `E_PHONE_INVALID`, no network call). Then
  `client.sendCode({apiId, apiHash}, phone)` stores `phoneCodeHash`, emits
  `{ phase: 'code', phoneMasked }`.
- `submitCode(code)`: uses the canonical staged flow
  `new Api.auth.SignIn({ phoneNumber, phoneCodeHash, phoneCode })` (see
  “GramJS quirks” for why `client.signInUser` cannot be used here).
  - `Api.auth.Authorization` ⇒ complete login.
  - `AuthorizationSignUpRequired` ⇒ `E_ACCOUNT_NOT_FOUND` (Siderale requires an
    existing account; no sign-up flow).
  - `SESSION_PASSWORD_NEEDED` ⇒ `{ phase: 'password', needsPassword: true }`.
- `submitPassword(password)`: calls
  `client.signInWithPassword({apiId, apiHash}, { password, onError })`.
  Wrong password ⇒ `E_PASSWORD_INVALID` and the user can retry; other errors are
  mapped through the table below.

### Session restore

`restore()` reads the StringSession from the injected vault, builds a fresh
GramJS client, connects with backoff and calls `client.getMe()`:

- success ⇒ refresh vault, emit `online`, start the connection monitor;
- `AUTH_KEY_UNREGISTERED`/`SESSION_REVOKED`/... ⇒ clear vault, emit
  `{ phase: 'logged_out', errorCode: 'E_SESSION_EXPIRED' }`;
- network failure ⇒ emit `{ phase: 'offline', errorCode: 'E_NETWORK' }` and
  **keep** the saved session (retry later / monitor reconnects);
- anything else ⇒ `phase: 'error'`, vault kept.

### Logout / dispose

`logout()`:
1. stops QR/phone flows and the monitor,
2. invalidates the session server-side with `client.invoke(new Api.auth.LogOut())`
   (8 s timeout; a network failure is tolerated),
3. disconnects the client, clears the vault, emits
   `{ phase: 'logged_out' }` — the local session is cleared even when offline.

`dispose()` only stops timers and disconnects; it never logs out and never
touches the vault.

### Reconnect

A 4 s monitor checks `client.connected`:

- two consecutive failed checks while `online` ⇒ emit
  `{ phase: 'offline', errorCode: 'E_NETWORK' }`,
- then reconnect with exponential backoff (1 s → 30 s, capped), re-verify with
  `getMe()` and emit `online` again. The saved session is never discarded
  because of connectivity. Only explicit auth errors clear it.

## Error mapping

`mapTelegramError()` in `helpers.ts` maps GramJS/Telegram errors to stable codes
(also returned in `AuthState.errorCode`):

| Telegram error | App code | Notes |
| --- | --- | --- |
| `FLOOD_WAIT_X`, `FLOOD_PREMIUM_WAIT_X`, GramJS `FloodWaitError` | `E_FLOOD_WAIT` | `onFloodWait(seconds, operation)` is called; `floodWaitSeconds` is exposed. |
| `PHONE_NUMBER_INVALID/_BANNED/_FLOOD/_OCCUPIED` | `E_PHONE_INVALID` | |
| `PHONE_CODE_INVALID/_EMPTY`, `PHONE_CODE_HASH_EMPTY` | `E_CODE_INVALID` | |
| `PHONE_CODE_EXPIRED` | `E_CODE_EXPIRED` | user requests a new code through `submitPhone()` |
| `PASSWORD_HASH_INVALID`, `PASSWORD_EMPTY` | `E_PASSWORD_INVALID` | |
| `SESSION_PASSWORD_NEEDED` | `E_PASSWORD_NEEDED` | internal transition signal |
| `API_ID_INVALID`, `API_ID_PUBLISHED_FLOOD` | `E_API_INVALID` | credentials are wrong |
| `AUTH_KEY_UNREGISTERED/_INVALID/_DUPLICATED`, `SESSION_REVOKED/EXPIRED`, `USER_DEACTIVATED` | `E_SESSION_EXPIRED` | vault is cleared |
| socket/timeout/disconnected errors | `E_NETWORK` | session kept |
| anything else | `E_UNKNOWN` | |

Additional codes produced by the service itself: `E_NO_API_KEY`,
`E_NOT_AUTHENTICATED`, `E_AUTH_FLOW`, `E_ACCOUNT_NOT_FOUND`. The remote store can
throw `E_CHANNEL_NOT_FOUND`, `E_CHANNEL_CREATE_FAILED`, `E_FILE_NOT_FOUND`,
`E_FILE_EMPTY`, `E_FILE_TOO_LARGE`, `E_MESSAGE_NOT_FOUND`, `E_DOWNLOAD_FAILED`,
`E_CDN_UNSUPPORTED`, `E_STORE_CLOSED` plus raw GramJS errors (the engine is
expected to retry/mark transfers).

## Upload strategy

- One Telegram message per `RemoteChunk`, always sent as a **document**
  (`forceDocument: true`, `supportsStreaming: true`,
  `DocumentAttributeFilename`), so the exact bytes and the file name survive.
- `uploadBuffer` uses `client.uploadFile({ file: CustomFile, workers: 1 })`
  followed by `client.sendFile(...)`; `uploadFile` streams from disk.
- Progress: GramJS reports a 0..1 fraction; it is converted back to
  `(sentBytes, totalBytes)` for the engine.
- Uploads are serialised by an internal promise-chain mutex and spaced by a
  configurable inter-chunk delay (default **300 ms**) to stay polite with the
  account.
- Size limits (`fileLimitBytes`): 1.9 GiB free / 3.9 GiB Premium. Telegram
  documents 2000 MiB / 4000 MiB; the margin leaves room for protocol overhead so
  a multi-GiB transfer cannot fail only at the very end.
- The resulting `RemoteChunk` carries the real `messageId` and document `size`;
  the document location (`id/accessHash/fileReference/dcId`) is cached for fast
  subsequent reads.

## Download strategy

`downloadRange(chunk, offset, length)`:

1. resolve the document: cache, otherwise
   `client.getMessages(entity, { ids: [messageId] })`,
2. loop over `upload.getFile` requests. The 1.0.2 range rules are mandatory and
   are what make cold ranged reads work:
   - the request offset is aligned **down to 4096 bytes**
     (`FILE_OFFSET_ALIGNMENT`) and the over-fetched prefix is trimmed;
   - the limit is a **power of two that is a multiple of 4096**, up to the
     configured request size (512 KiB default);
   - the request **never crosses a 1 MiB boundary** of the document (Telegram
     answers `LIMIT_INVALID` otherwise);
   - the limit is clamped to the remaining document bytes; a tail smaller than
     4096 bytes still uses the minimum block;
3. stop on EOF (`bytes.length < limit`) or when enough bytes were collected,
4. `FILE_REFERENCE_EXPIRED` / `FILEREF_UPGRADE_NEEDED` ⇒ re-fetch the message
   once and continue from the current offset,
5. `FILE_MIGRATE_X` ⇒ borrow a sender for the proper DC via
   `client.getSender(dc)` + `invokeWithSender` (documents often live in another
   DC than the account's main one).

`downloadAll` = `downloadRange(0, size)`. The engine's provider reads
**unencrypted** files as exact Telegram byte ranges (no whole 16 MiB part), while
encrypted chunks are downloaded whole because AES-GCM authenticates the complete
payload. Files are never downloaded through `client.downloadMedia` /
`iterDownload`: the engine needs arbitrary byte ranges and a bounded request
size.

Caches (`documentLocations`, `indexCache`, dialogs, channel entities) live in
memory and are cleared by `close()`.

## Rate limiting

- GramJS client is created with `floodSleepThreshold: 0`, so FLOOD errors are
  surfaced instead of silently sleeping inside the library.
- Every remote operation goes through `withFloodRetry()`: it calls
  `onFloodWait(seconds, operation)`, sleeps `min(seconds, 300)`, and retries up
  to 4 times before giving up.
- Uploads: one worker, serialised, 300 ms spacing.
- Reads: 200 messages per page (dialogs, index scan, sync media), no parallel
  enumeration.
- Known limitation: inside `client.uploadFile`, GramJS catches `FloodWaitError`
  for individual `saveFilePart` calls and sleeps internally (it does not bubble
  to our `withFloodRetry`), so an upload can pause for the requested flood
  duration without the `onFloodWait` toast. Splitting large transfers into
  smaller chunks bounds the exposure.

## Privacy notes — what is stored where

| Data | Where | Protection |
| --- | --- | --- |
| API credentials (`api_id`/`api_hash`) | Provided by the app's credentials store (`resolveCredentials`); never hard-coded here. | Whatever the app uses (DPAPI for custom keys, build define for bundled keys). |
| Telegram session (auth key, DC) | `StringSession` in memory; persisted only through `SessionVault` (`DpapiSessionVault` ⇒ `%APPDATA%/…/session.bin`) | **DPAPI via Electron `safeStorage` only.** If DPAPI is unavailable the session is not persisted (a new login is required); a legacy `PLAIN`-prefixed file is deleted and ignored. Plaintext persistence exists only behind the explicit `SIDERALE_ALLOW_PLAINTEXT_SESSION=1` test/CI flag and is never shipped or set in production. |
| Account info (name, masked phone, premium, avatar colour) | In memory only, emitted to the renderer through `AuthState`. | The **full phone number is never exposed**: only `maskPhone()` output (`+39 •• ••• 6712`) reaches the UI/logs. |
| Phone numbers, codes, passwords, session strings, `api_hash`, QR data URLs | Never logged and never written to disk by this layer. Every log line passes through `scrubForLog()`. | |
| Files and index payloads | Telegram (private broadcast channels) + caption marker | Telegram-side; client-side encryption is handled by the engine (`src/main/engine/crypto.ts`), not by this layer. |

GramJS is configured with a custom logger that only forwards `warn`/`error`
messages after redaction; debug payload logging is disabled.

## Channels layout

- Drive channel: exact title = `Settings.channelTitle`, `about` contains
  `Siderale Drive storage`. `ensureDriveChannel(title, about)` searches the first
  200 dialogs (own broadcast channels), verifies the about marker via
  `channels.getFullChannel`, and creates the channel with
  `channels.createChannel` when missing. Created channels are remembered for the
  lifetime of the store.
- Folder channels: `<folder title> · Siderale`, same about marker, created on
  demand by `createFolderChannel`.
- Index messages: documents in the drive channel whose caption starts with
  `SIDERALE_INDEX:<generation>:<deviceId>:<updatedAt>:`. `listIndexMessages`
  returns them newest generation/updatedAt first; `downloadIndexMessage`
  downloads the payload.
- Sync: read-only. `listSyncMedia(['saved', '-100…'])` reads Saved Messages
  (`entity 'me'`) and the requested channels (creator-check done by the UI),
  pages of 200 messages with `InputMessagesFilterPhotoVideo` and
  `InputMessagesFilterDocument`, and maps metadata only — media is never
  downloaded. `date` is in **milliseconds** (`message.date * 1000`).

## GramJS 2.26.22 quirks discovered

1. **No `client.logOut()` helper.** The typings only expose
   `Api.auth.LogOut`; logout is implemented as
   `client.invoke(new Api.auth.LogOut())`. Calling the non-existent helper would
   throw at runtime.
2. **`client.signInUser()` cannot be used for the staged phone flow.** It always
   calls `sendCode` first (`client/auth.js`), which sends a *new* code and
   invalidates the hash the user's code belongs to; `UserAuthParams` has no
   `phoneCodeHash` field. The service therefore uses the canonical second step
   `Api.auth.SignIn({ phoneNumber, phoneCodeHash, phoneCode })` and
   `client.signInWithPassword()` for 2FA (which is exactly what GramJS uses
   internally).
3. **`channels.createChannel` has no `megaphone` flag** (only `broadcast`,
   `megagroup`, `forImport`, `forum`). A broadcast channel is created with
   `broadcast: true`.
4. Only a handful of typed error classes exist (`FloodWaitError`,
   `SlowModeWaitError`, `FileMigrateError`, `UserMigrateError`, …). Every other
   RPC error is a generic `RPCError` whose `errorMessage` string is the signal,
   so error mapping is text based. `FloodWaitError.errorMessage` is human text
   ("A wait of N seconds is required") and the machine value is `.seconds`.
5. `upload.getFile` takes a `long` offset (`big-integer`); passing a JS number
   works at runtime (the serializer converts it), the service casts it at the
   boundary. Offsets should be 4096-byte aligned.
6. `uploadFile` with an in-memory `CustomFile` (empty `path`) larger than
   `maxBufferSize` (default ~20 MiB) tries to read from `path` and fails. The
   store passes `maxBufferSize = buffer.length` for buffered uploads; file-path
   uploads keep streaming from disk.
7. `signInUserWithQrCode` polls the QR token in its own loop (~30 s per token)
   and registers an `UpdateLoginToken` handler that it never removes; cancelling
   is done by throwing from the `qrCode` callback + disconnecting the client.
8. QR `expires` is in **seconds**; the emitted `qrExpiresAt` is a millisecond
   epoch.
9. `Api.ChannelFull.about` is only available through `channels.getFullChannel`;
   `Api.Channel` from dialogs has no `about` field.

## How to test with real credentials (test DC and production)

Unit tests (no network, no Electron):

```
node scripts/test.mjs            # bundles with esbuild and runs node:test
```

They cover phone masking/normalisation, error-code mapping, index caption
round-trip, `tg://login` base64url conversion, premium limit selection,
deterministic avatar colours, account info building, log redaction, the AES
shim (FIPS-197/OpenSSL/differential), the `getFile` range clamps and the
test-DC helpers.

**Test-DC harness (maintainer tooling, 1.0.2).** The project's tooling includes
`src/main/dev/telegram-dc-harness.ts` driven by `node scripts/test-telegram-dc.mjs`
(kept out of the installer) to exercise login/sign-up, channel creation, upload,
ranged download, index generations and deletion against the official Telegram
test DC. GramJS `testServers` only changes WebSocket URLs, so the harness
**forces the session DC** via `session.setDC(id, address, port)`:

```powershell
$env:SIDERALE_TELEGRAM_TEST_DC = "1"     # enable test DC + forced endpoint
$env:SIDERALE_TEST_SIGNUP = "1"          # allow first-login sign-up for official test numbers
$env:SIDERALE_CREDENTIALS_DIR = "C:\Users\<you>\AppData\Roaming\Siderale Drive"  # read in place
# optional explicit endpoint (default DC2 149.154.167.40:443):
# $env:SIDERALE_TEST_DC_ID="1"; $env:SIDERALE_TEST_DC_ADDRESS="149.154.175.10"; $env:SIDERALE_TEST_DC_PORT="443"
node scripts/test-telegram-dc.mjs
```

`SIDERALE_TELEGRAM_TEST_DC` and `SIDERALE_TEST_SIGNUP` are read by
`telegram-service.ts`/`helpers.ts`; `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT` are
validated test-only overrides; `SIDERALE_CREDENTIALS_DIR` points at the DPAPI
credentials, which are read in place and never copied. Test-DC accounts and API
keys are separate from production.

**Observed result (2026-12-02, 1.0.2): blocked by Telegram, not by the app.**
`auth.sendCode` succeeds on the test DC (so transport and MTProto work), but
sign-in with the reserved `99966XYYYY` numbers returns `PHONE_CODE_INVALID`.
Attempts covered DC2 `149.154.167.40:443`, DC1 `149.154.175.10:443`; DC3 was not attempted (harness ready; known
address `149.154.175.117:443`) (numbers including `9996621234` and
`9996622345` with the configured test code). The **only official source
consulted** is <https://core.telegram.org/api/auth#test-accounts> (test number
format `99966XYYYY`, code `XXXXX`, X in 1..3); no further Telegram policy is
claimed. What would unblock the test: a **pre-registered test account** or test
credentials supplied via the my.telegram.org test panel. The harness is ready.
Evidence: `artifacts/telegram-dc-102.log`, `telegram-dc-dc1.log`,
`telegram-dc-test.json`.

Manual live test:

1. Put test credentials in `.env.local` (never committed) or enter them in the
   sign-in screen credentials form:
   ```
   SIDERALE_API_ID=123456
   SIDERALE_API_HASH=0123456789abcdef0123456789abcdef
   ```
   `scripts/build.mjs` bakes them into the main bundle as
   `__SIDERALE_BUILD_API_*` for the bundled-key build, or the app's credentials
   store/`SIDERALE_API_ID` env can be used by `resolveCredentials()`. Use a
   dedicated test account — not the user's main account.
2. Optional Telegram **test DC**: `SIDERALE_TELEGRAM_TEST_DC=1` makes the client
   use the test servers, but `testServers` alone only changes WebSocket URLs —
   set `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT` to force the real test-DC endpoint
   (default DC2 `149.154.167.40:443`). Test-DC accounts/API keys are separate
   from production.
3. Smoke checklist: QR shown + expires + refresh; QR sign-in (including a 2FA
   account); phone/code/2FA; restart with saved session (and DPAPI-unavailable
   path requiring a new login); airplane-mode reconnect; logout then login
   again; create drive channel + folder channel; verify the **real store is
   attached to the drive** after login/restore/reconnect (uploads actually reach
   the account, not the mock); upload small (<20 MiB buffer), medium (>20 MiB
   buffer) and file-path uploads with the configured upload concurrency and
   speed limit; ranged download across the 512 KiB boundaries and a cross-DC
   file with the configured download concurrency; `deleteMessages`;
   `listIndexMessages` after two `uploadIndex` calls; `listSyncMedia` on Saved
   Messages; device-name change restarting the client with the saved session.
   Test credentials and errors: failures must surface in the Log with a
   translated message and hint.

Do **not** run the test account against real channels containing user data: the
manual test only touches channels it creates.

## Wiring checklist for the app shell

```ts
import { createTelegramService } from './services/telegram/telegram-service';

const telegram = createTelegramService({
  resolveCredentials: async () => credentialsStore.get(), // null when unconfigured
  session: new DpapiSessionVault(dataDir, logger),        // src/main/engine/session-vault.ts
  dataDir,
  onAuthChange: (state) => broadcast('auth', state),
  onLog: (level, message) => logger[level]('telegram', message),
  onFloodWait: (seconds, operation) => broadcast('toast', floodToast(seconds, operation)),
});

await telegram.init();          // emits starting → logged_out | error(E_NO_API_KEY)
const restored = await telegram.restore();
if (!restored) { /* show login UI, call startQrLogin()/submitPhone() */ }
// engine wiring: telegram.remote() once online, telegram.account is part of AuthState
// shutdown: await telegram.dispose()   (quit)  |  await telegram.logout() (user action)
```

The service does not mount the drive or broadcast events itself: it only calls
the injected callbacks, so the backend shell remains the single owner of
`Broadcast`/`Logger` and of the UI-facing `AuthState`.

Implementation notes for the shell:

- `AuthState.account` is the only place account data is exposed.
- `phase === 'error' && errorCode === 'E_NO_API_KEY'` means the credentials
  screen is mandatory; the service performs no network calls in that state.
- `phase === 'offline'` is a transient state with `account` preserved; the
  monitor reconnects automatically.
- `remote()` throws `Error('E_NOT_AUTHENTICATED')` while offline, so the engine
  should check `isOnline()` (or catch) before transfer operations.
