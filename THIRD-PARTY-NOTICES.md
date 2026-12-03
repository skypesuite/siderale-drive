# Third-party notices — Componenti di terze parti

**Siderale Drive 1.0.2** — Copyright (c) 2026 Ismaele Ballarin.
The application's own source code is MIT-licensed (see [LICENSE](LICENSE)).
Third-party components keep their own licenses and copyrights, listed below.

This document is provided in English and Italian. In case of conflict, the
English text prevails. / Questo documento è disponibile in inglese e italiano.
In caso di conflitto prevale il testo inglese.

**Last verified:** 2026-12-02 (Siderale Drive 1.0.2), against `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `node_modules/`, `vendor/` and the production licence
report (`pnpm licenses list --prod`, captured in `artifacts/licenses.json`).
The repository does not commit the large vendor binaries: `scripts/fetch-vendor.mjs`
downloads the official rclone archive and WinFsp MSI and verifies the pinned
SHA-256 values before use, and the packagers include those exact files. Release
artifact hashes are published in `SHA256SUMS.txt` and `CHANGELOG.md`.

---

## 1. English

### 1.1 Runtime components shipped with the application

| Component | Version | License | Copyright | Role |
| --- | --- | --- | --- | --- |
| Electron | 45.5.0 | MIT | Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc. | Desktop shell (main + renderer + preload) |
| Chromium | bundled with Electron 45.5.0 | BSD-3-Clause and other licenses | Copyright (c) The Chromium Authors and contributors | Rendering engine inside Electron; full list in `node_modules/electron/dist/LICENSES.chromium.html` |
| Node.js | 24.22.3 (embedded in Electron 45.5.0) | MIT | Copyright (c) Node.js contributors, OpenJS Foundation | JavaScript runtime of the main process |
| React | 19.3.1 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates | User interface |
| React DOM | 19.3.1 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates | User interface |
| GramJS (`telegram`) | 2.26.22 | MIT | Copyright (c) 2019 GramJS | MTProto client for the official Telegram API |
| AES/IGE shim (`@cryptography/aes`, local package `vendor/aes-ige`) | 0.1.1 (package name/version kept for GramJS compatibility) | **MIT** | Copyright (c) 2026 Ismaele Ballarin | Original AES/IGE/CTR implementation on Node `crypto` used by GramJS; replaces the GPL-3.0-or-later upstream package (see 1.2) |
| qrcode | 1.5.4 | MIT | Copyright (c) 2012 Ryan Day | QR code generation for login |
| rclone (`vendor/rclone/rclone.exe`) | 1.76.0 | MIT | Copyright (c) Nick Craig-Wood and contributors | WebDAV client + VFS used for the mounted drive |
| WinFsp (`vendor/winfsp/winfsp-2.2.26323.msi`) | 2.2.26323 | GPLv3 with FLOSS exception (see 1.3) | Copyright (C) Bill Zissimopoulos / NAVIMATICS LLC | Signed Windows kernel file-system driver, installed separately with consent |

Notes:

- Electron's distribution also contains FFmpeg, ICU, V8, Skia and other
  components under their own licenses; the authoritative list is
  `node_modules/electron/dist/LICENSES.chromium.html` and
  `node_modules/electron/dist/LICENSE`.
- The exact Chromium version is determined by Electron 45.5.0 and is shown at
  runtime in the app's Information/About screen.
- `rclone.exe` is the official Windows x64 build. SHA-256 of the vendored file:
  `ACD80683E23151E93BBE0D6FFA74D26E542EC510332F630BEECB9944F8D1A623`.
- The WinFsp MSI is the official, unmodified installer, Authenticode-signed by
  NAVIMATICS LLC (valid at the time of writing). SHA-256 of the vendored file:
  `36CE01F9EEDBBE6842B7FB4BEDC79D7D4F71983E8ACEB6877B46A07B331C7E19`.
- The shim in `vendor/aes-ige` is a project-original implementation, not a copy
  of the upstream package: `vendor/aes-ige/index.js`, license
  `vendor/aes-ige/LICENSE`, tests `tests/unit/aes-shim.test.ts` against the
  reference vectors in `tests/fixtures/aes-oracle-vectors.json`. It is wired in
  through the `pnpm-workspace.yaml` override
  `"@cryptography/aes": "file:vendor/aes-ige"`.
- **1.0.2 performance rewrite (same MIT code, no new dependencies):** the shim
  was optimized with a persistent native ECB cipher per instance, buffer-native
  IGE, a CTR endianness fix and `bufferToWords` validation. Measured IGE
  512 KiB: 0.37 → 14.74 MB/s encrypt, 0.30 → 14.82 MB/s decrypt; 16-byte AES
  call 41.5 → 1.04 µs. Correctness is covered by FIPS-197 and OpenSSL IGE
  vectors plus 3,446 random differential inputs against the saved 1.0.1
  reference. Full details, benchmarks and deviations: [docs/aes-ige.md](docs/aes-ige.md).
  The production dependency tree is unchanged (no packages added or removed) and
  still contains no GPL/AGPL/LGPL code.

### 1.2 Production dependency licences (no GPL/AGPL)

The packaged application ships the production dependency tree resolved by
`pnpm-lock.yaml`. A production-only licence report (`pnpm licenses list --prod`,
captured in `artifacts/licenses.json`) shows these licence families, with
**no GPL, AGPL or LGPL packages**:

| Licence | Packages |
| --- | --- |
| MIT | 50 packages, including `@cryptography/aes` (local MIT shim), `async-mutex`, `buffer`, `htmlparser2`, `mime`, `node-localstorage`, `qrcode`, `socks`, `store2`, `telegram`, `ts-custom-error`, `yargs` and GramJS/qrcode helpers |
| ISC | 17 packages, including `cliui`, `get-caller-file`, `set-blocking`, `which-module`, `y18n`, `yargs-parser`, `es5-ext` family |
| BSD-2-Clause | `domelementtype` 2.3.0, `domhandler` 4.3.1, `domutils` 2.8.0, `entities` 2.2.0 |
| BSD-3-Clause | `ieee754` 1.2.1 |
| Apache-2.0 | `websocket` 1.0.35 |
| Unlicense | `big-integer` 1.6.52 |
| MIT AND Zlib | `pako` 2.2.0 |
| BlueOak-1.0.0 | `graceful-fs` 4.2.12 |
| 0BSD | `tslib` 2.9.1 |

Selected transitive runtime dependencies (verified in `node_modules` on
2026-12-02):

| Package | Version | License | Required by |
| --- | --- | --- | --- |
| `@cryptography/aes` | 0.1.1 (local shim) | MIT | GramJS |
| `async-mutex` | 0.3.2 | MIT | GramJS |
| `big-integer` | 1.6.52 | Unlicense | GramJS |
| `buffer` | 6.0.3 | MIT | GramJS |
| `htmlparser2` | 6.1.0 | MIT | GramJS |
| `mime` | 3.0.0 | MIT | GramJS |
| `node-localstorage` | 2.2.1 | MIT | GramJS |
| `pako` | 2.2.0 | MIT AND Zlib | GramJS |
| `path-browserify` | 1.0.1 | MIT | GramJS |
| `real-cancellable-promise` | 1.2.3 | MIT | GramJS |
| `socks` | 2.8.11 | MIT | GramJS |
| `store2` | 2.14.4 | MIT | GramJS |
| `ts-custom-error` | 3.3.1 | MIT | GramJS |
| `websocket` | 1.0.35 | Apache-2.0 | GramJS |
| `bufferutil` | 4.2.0 | MIT | optional native addon of `websocket` |
| `utf-8-validate` | 5.0.10 | MIT | optional native addon of `websocket` |
| `dijkstrajs` | 1.0.3 | MIT | qrcode |
| `pngjs` | 5.0.0 | MIT | qrcode |
| `yargs` | 15.4.1 | MIT | qrcode |
| `cliui` | 6.0.0 | ISC | yargs |
| `decamelize` | 1.2.0 | MIT | yargs |
| `find-up` | 4.1.0 | MIT | yargs |
| `get-caller-file` | 2.0.5 | ISC | yargs |
| `require-directory` | 2.1.1 | MIT | yargs |
| `require-main-filename` | 2.0.0 | ISC | yargs |
| `set-blocking` | 2.0.0 | ISC | yargs |
| `string-width` | 4.2.3 | MIT | yargs |
| `which-module` | 2.0.1 | ISC | yargs |
| `wrap-ansi` | 6.2.0 | MIT | yargs |
| `y18n` | 4.0.3 | ISC | yargs |
| `yargs-parser` | 18.1.3 | ISC | yargs |
| `domelementtype`, `domhandler`, `domutils`, `entities` | 2.3.0 / 4.3.1 / 2.8.0 / 2.2.0 | BSD-2-Clause | htmlparser2 |
| `yaeti` | 0.0.6 | MIT | websocket |
| `is-typedarray` | 1.0.0 | MIT | typedarray-to-buffer → websocket |
| `typedarray-to-buffer` | 3.1.5 | MIT | websocket |
| `node-gyp-build` | 4.8.4 | MIT | native addons |
| `inherits` | 2.0.4 | ISC | buffer |
| `isarray` | 1.0.0 | MIT | buffer |
| `safe-buffer` | 5.1.2 | MIT | buffer |
| `base64-js` | 1.5.1 | MIT | buffer |
| `ieee754` | 1.2.1 | BSD-3-Clause | buffer |

Optional native addons (`bufferutil`, `utf-8-validate`) are only present when
the installation built them; GramJS works without them. A complete,
machine-readable licence dump can be regenerated from the lockfile with
`pnpm licenses list --prod`.

### 1.3 WinFsp — GPLv3 with FLOSS exception (summary)

The vendored file `vendor/winfsp/winfsp-2.2.26323.msi` is the **official,
unmodified WinFsp installer**, redistributed under the special exception
written by the WinFsp author. The exception reads, in summary:

> The WinFsp project is Copyright (C) Bill Zissimopoulos and is licensed under
> GPLv3. As a special exception, additional permissions are granted to Free/
> Libre and Open Source Software (FLOSS) without requiring that such software
> be covered by the GPLv3:
>
> 1. permission to link with a platform-specific version of the WinFsp DLL
>    (`winfsp-x64.dll` etc.);
> 2. permission to distribute unmodified binary releases of the WinFsp
>    installer as released by the WinFsp project.
>
> These permissions (and no other) are granted provided that the software:
>
> 1. is distributed under a license that satisfies the Free Software
>    Definition v1.141 or the Open Source Definition v1.9;
> 2. includes the copyright notice **“WinFsp - Windows File System Proxy,
>    Copyright (C) Bill Zissimopoulos”** and a link to the WinFsp repository in
>    its user interface and any user-facing documentation;
> 3. is not linked or distributed with proprietary (non-FLOSS) software.

How Siderale Drive uses WinFsp:

- The application source code is **MIT-licensed** (OSD-compliant). All bundled
  third-party software listed in this document is open source, and the
  production dependency tree contains no GPL/AGPL packages (the GramJS AES
  dependency has been replaced by the project's MIT shim). No proprietary
  component is intentionally bundled.
- WinFsp is **not linked** into Siderale Drive's code. The unmodified official
  MSI is shipped as a resource; the installed WinFsp driver is used at runtime
  by the bundled `rclone.exe` (MIT) when mounting the drive. The user installs it
  explicitly, after consent, through the official installer.
- The required notice and link appear in this document, in
  [README.md](README.md), in [README.it.md](README.it.md), in
  [SECURITY.md](SECURITY.md) and in the user manuals
  ([docs/MANUALE_IT.md](docs/MANUALE_IT.md), [docs/MANUAL_EN.md](docs/MANUAL_EN.md),
  [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md)).
- The About screen of the app links to these third-party notices, and the
  installer ships this file (plus the licence, security, trademark and README
  documents) inside `resources/docs/`, so the required notice is reachable from
  the user interface as well as from the user-facing documentation.

Required notice, reproduced verbatim:

> **WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos**
> <https://github.com/winfsp/winfsp>

### 1.4 Build-time and development dependencies (not shipped in the app)

| Component | Version | License | Copyright | Role |
| --- | --- | --- | --- | --- |
| esbuild | 0.28.2 | MIT | Copyright (c) Evan Wallace | Bundling the main/preload/renderer/test code |
| electron-builder | 26.18.0 | MIT | Copyright (c) 2015 Loopline Systems | NSIS/portable packaging |
| TypeScript | 5.9.3 | Apache-2.0 | Copyright (c) Microsoft Corporation | Type checking |
| `@types/node`, `@types/react`, `@types/react-dom`, `@types/qrcode` | 24.10.1 / 19.3.3 / 19.3.0 / 1.5.6 | MIT | DefinitelyTyped contributors | Type definitions |

These tools are used only to produce and test the application and are not
distributed inside the released binaries. The packaged app excludes the
generated test folder (`dist/tests`).

### 1.5 Clean-room statement and provenance

No source code was copied from other Telegram-drive projects, Telegram client
projects or similar applications. The implementation — including the
`vendor/aes-ige` MIT shim — was written for Siderale Drive starting from the
public Telegram API documentation, the MTProto protocol and the documentation of
the third-party libraries listed above. The vendored rclone and WinFsp binaries
are unmodified official releases, restored and hash-verified by
`scripts/fetch-vendor.mjs`.

### 1.6 License texts

Full license texts are shipped with each component:

- `node_modules/electron/dist/LICENSE` and
  `node_modules/electron/dist/LICENSES.chromium.html`;
- `node_modules/telegram/LICENSE`, `node_modules/qrcode/LICENSE`,
  `node_modules/react/LICENSE`, `node_modules/react-dom/LICENSE`,
  `node_modules/electron-builder/LICENSE`;
- `vendor/aes-ige/LICENSE` (MIT, local AES/IGE shim);
- `vendor/winfsp/LICENSE-WinFsp.txt` (full GPLv3 + exception);
- upstream release archives for rclone;
- `package.json` of the packages whose license file is not included in the npm
  tarball (esbuild, TypeScript, and some transitive packages).

Release artifact hashes are not embedded in this document: they are published
with the release in `SHA256SUMS.txt` and in `CHANGELOG.md`.

---

## 2. Italiano

### 2.1 Componenti runtime incluse nell'applicazione

| Componente | Versione | Licenza | Copyright | Ruolo |
| --- | --- | --- | --- | --- |
| Electron | 45.5.0 | MIT | Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc. | Shell desktop (main + renderer + preload) |
| Chromium | inclusa in Electron 45.5.0 | BSD-3-Clause e altre licenze | Copyright (c) The Chromium Authors e contributori | Motore di rendering dentro Electron; elenco completo in `node_modules/electron/dist/LICENSES.chromium.html` |
| Node.js | 24.22.3 (incluso in Electron 45.5.0) | MIT | Copyright (c) Node.js contributors, OpenJS Foundation | Runtime JavaScript del processo principale |
| React | 19.3.1 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates | Interfaccia utente |
| React DOM | 19.3.1 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates | Interfaccia utente |
| GramJS (`telegram`) | 2.26.22 | MIT | Copyright (c) 2019 GramJS | Client MTProto per l'API ufficiale di Telegram |
| Shim AES/IGE (`@cryptography/aes`, pacchetto locale `vendor/aes-ige`) | 0.1.1 (nome/versione mantenuti per compatibilità GramJS) | **MIT** | Copyright (c) 2026 Ismaele Ballarin | Implementazione originale AES/IGE/CTR su `crypto` di Node usata da GramJS; sostituisce il pacchetto upstream GPL-3.0-or-later (vedi 2.2) |
| qrcode | 1.5.4 | MIT | Copyright (c) 2012 Ryan Day | Generazione dei codici QR per l'accesso |
| rclone (`vendor/rclone/rclone.exe`) | 1.76.0 | MIT | Copyright (c) Nick Craig-Wood e contributori | Client WebDAV + VFS usato per l'unità montata |
| WinFsp (`vendor/winfsp/winfsp-2.2.26323.msi`) | 2.2.26323 | GPLv3 con eccezione FLOSS (vedi 2.3) | Copyright (C) Bill Zissimopoulos / NAVIMATICS LLC | Driver kernel firmato per il file system di Windows, installato separatamente con consenso |

Note:

- La distribuzione di Electron contiene anche FFmpeg, ICU, V8, Skia e altre
  componenti con licenze proprie; l'elenco autorevole è
  `node_modules/electron/dist/LICENSES.chromium.html` e
  `node_modules/electron/dist/LICENSE`.
- La versione esatta di Chromium è determinata da Electron 45.5.0 ed è visibile
  a runtime nella schermata Informazioni dell'app.
- `rclone.exe` è la build ufficiale per Windows x64. SHA-256 del file incluso:
  `ACD80683E23151E93BBE0D6FFA74D26E542EC510332F630BEECB9944F8D1A623`.
- L'MSI di WinFsp è l'installer ufficiale non modificato, firmato Authenticode
  da NAVIMATICS LLC (firma valida al momento della scrittura). SHA-256 del file
  incluso: `36CE01F9EEDBBE6842B7FB4BEDC79D7D4F71983E8ACEB6877B46A07B331C7E19`.
- Lo shim in `vendor/aes-ige` è un'implementazione originale del progetto, non
  una copia del pacchetto upstream: `vendor/aes-ige/index.js`, licenza
  `vendor/aes-ige/LICENSE`, test `tests/unit/aes-shim.test.ts` contro i vettori
  di riferimento in `tests/fixtures/aes-oracle-vectors.json`. È collegato
  tramite l'override in `pnpm-workspace.yaml`
  `"@cryptography/aes": "file:vendor/aes-ige"`.
- **Riscrittura prestazionale 1.0.2 (stesso codice MIT, nessuna nuova
  dipendenza):** lo shim è stato ottimizzato con una cifratura ECB nativa
  persistente per istanza, IGE buffer-native, correzione dell'endianness CTR e
  validazione di `bufferToWords`. IGE 512 KiB misurato: 0,37 → 14,74 MB/s in
  cifratura, 0,30 → 14,82 MB/s in decifratura; chiamata AES da 16 byte 41,5 →
  1,04 µs. Correttezza coperta da vettori FIPS-197 e IGE OpenSSL più 3.446 input
  differenziali random rispetto al riferimento 1.0.1 salvato. Dettagli,
  benchmark e note: [docs/aes-ige.md](docs/aes-ige.md). L'albero delle
  dipendenze di produzione è invariato (nessun pacchetto aggiunto o rimosso) e
  non contiene codice GPL/AGPL/LGPL.
- I binari rclone/WinFsp non sono committati: `scripts/fetch-vendor.mjs` li
  scarica dalle release ufficiali e verifica gli SHA-256 fissati.

### 2.2 Licenze delle dipendenze di produzione (nessuna GPL/AGPL)

L'applicazione confezionata include l'albero delle dipendenze di produzione
risolto da `pnpm-lock.yaml`. Un report delle sole dipendenze di produzione
(`pnpm licenses list --prod`, salvato in `artifacts/licenses.json`) mostra le
seguenti famiglie di licenze, **senza pacchetti GPL, AGPL o LGPL**:

| Licenza | Pacchetti |
| --- | --- |
| MIT | 50 pacchetti, tra cui `@cryptography/aes` (shim MIT locale), `async-mutex`, `buffer`, `htmlparser2`, `mime`, `node-localstorage`, `qrcode`, `socks`, `store2`, `telegram`, `ts-custom-error`, `yargs` e helper di GramJS/qrcode |
| ISC | 17 pacchetti, tra cui `cliui`, `get-caller-file`, `set-blocking`, `which-module`, `y18n`, `yargs-parser` e la famiglia `es5-ext` |
| BSD-2-Clause | `domelementtype` 2.3.0, `domhandler` 4.3.1, `domutils` 2.8.0, `entities` 2.2.0 |
| BSD-3-Clause | `ieee754` 1.2.1 |
| Apache-2.0 | `websocket` 1.0.35 |
| Unlicense | `big-integer` 1.6.52 |
| MIT AND Zlib | `pako` 2.2.0 |
| BlueOak-1.0.0 | `graceful-fs` 4.2.12 |
| 0BSD | `tslib` 2.9.1 |

La tabella completa delle dipendenze transitive runtime verificate è nella
sezione inglese 1.2 (stessi pacchetti, stesse versioni e licenze). Un elenco
completo e leggibile a macchina può essere rigenerato dal lockfile con
`pnpm licenses list --prod`.

### 2.3 WinFsp — GPLv3 con eccezione FLOSS (sintesi)

Il file `vendor/winfsp/winfsp-2.2.26323.msi` è l'**installer ufficiale non
modificato** di WinFsp, ridistribuito con l'eccezione speciale dell'autore. In
sintesi:

> WinFsp è Copyright (C) Bill Zissimopoulos ed è distribuito con GPLv3. Come
> eccezione speciale, sono concessi permessi aggiuntivi al software Free/Libre
> e Open Source (FLOSS) senza obbligarlo a essere coperto dalla GPLv3:
>
> 1. permesso di collegarsi a una versione platform-specific della DLL di
>    WinFsp (`winfsp-x64.dll` ecc.);
> 2. permesso di distribuire release binarie non modificate dell'installer
>    WinFsp così come pubblicate dal progetto.
>
> Questi permessi (e nessun altro) sono concessi a condizione che il software:
>
> 1. sia distribuito con una licenza che soddisfa la Free Software Definition
>    v1.141 o la Open Source Definition v1.9;
> 2. includa l'avviso di copyright **“WinFsp - Windows File System Proxy,
>    Copyright (C) Bill Zissimopoulos”** e un link al repository WinFsp nella
>    propria interfaccia e in ogni documentazione per l'utente;
> 3. non sia collegato o distribuito con software proprietario (non FLOSS).

Come Siderale Drive usa WinFsp:

- Il codice dell'applicazione è **MIT** (conforme OSD). Tutto il software di
  terze parti incluso ed elencato in questo documento è open source e l'albero
  delle dipendenze di produzione non contiene pacchetti GPL/AGPL (la dipendenza
  AES di GramJS è stata sostituita dallo shim MIT del progetto). Nessuna
  componente proprietaria è inclusa intenzionalmente.
- WinFsp **non è collegato** al codice di Siderale Drive. L'MSI ufficiale non
  modificato è incluso come risorsa; il driver installato è usato a runtime dal
  `rclone.exe` incluso (MIT) durante il montaggio. L'utente lo installa
  esplicitamente, dopo consenso, con l'installer ufficiale.
- L'avviso e il link richiesti compaiono in questo documento, in
  [README.md](README.md), in [README.it.md](README.it.md), in
  [SECURITY.md](SECURITY.md) e nei manuali utente
  ([docs/MANUALE_IT.md](docs/MANUALE_IT.md), [docs/MANUAL_EN.md](docs/MANUAL_EN.md),
  [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md)).
- La schermata Informazioni dell'app rimanda a questi avvisi di terze parti e
  l'installer include questo file (insieme a licenza, sicurezza, marchio e
  README) in `resources/docs/`, così l'avviso è raggiungibile anche
  dall'interfaccia utente oltre che dalla documentazione.

Avviso richiesto, riprodotto testualmente:

> **WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos**
> <https://github.com/winfsp/winfsp>

### 2.4 Dipendenze di build e sviluppo (non incluse nell'app)

| Componente | Versione | Licenza | Copyright | Ruolo |
| --- | --- | --- | --- | --- |
| esbuild | 0.28.2 | MIT | Copyright (c) Evan Wallace | Bundling di main/preload/renderer/test |
| electron-builder | 26.18.0 | MIT | Copyright (c) 2015 Loopline Systems | Packaging NSIS/portable |
| TypeScript | 5.9.3 | Apache-2.0 | Copyright (c) Microsoft Corporation | Controllo dei tipi |
| `@types/node`, `@types/react`, `@types/react-dom`, `@types/qrcode` | 24.10.1 / 19.3.3 / 19.3.0 / 1.5.6 | MIT | Contributori DefinitelyTyped | Definizioni dei tipi |

Questi strumenti servono solo a produrre e testare l'applicazione e non sono
distribuiti dentro i binari rilasciati. L'app confezionata esclude la cartella
dei test generata (`dist/tests`).

### 2.5 Dichiarazione clean-room e provenienza

Nessun codice sorgente è stato copiato da altri progetti simili, da client
Telegram o da applicazioni analoghe. L'implementazione — incluso lo shim MIT
`vendor/aes-ige` — è stata scritta per Siderale Drive partendo dalla
documentazione pubblica dell'API di Telegram, dal protocollo MTProto e dalla
documentazione delle librerie di terze parti elencate sopra. I binari inclusi di
rclone e WinFsp sono release ufficiali non modificate, ripristinate e verificate
con hash da `scripts/fetch-vendor.mjs`.

### 2.6 Testi delle licenze

I testi completi sono inclusi con ogni componente:

- `node_modules/electron/dist/LICENSE` e
  `node_modules/electron/dist/LICENSES.chromium.html`;
- `node_modules/telegram/LICENSE`, `node_modules/qrcode/LICENSE`,
  `node_modules/react/LICENSE`, `node_modules/react-dom/LICENSE`,
  `node_modules/electron-builder/LICENSE`;
- `vendor/aes-ige/LICENSE` (MIT, shim AES/IGE locale);
- `vendor/winfsp/LICENSE-WinFsp.txt` (GPLv3 completa + eccezione);
- archivi delle release upstream per rclone;
- `package.json` dei pacchetti la cui licenza non è inclusa nel tarball npm
  (esbuild, TypeScript e alcune dipendenze transitive).

Gli hash degli artefatti di release non sono incorporati in questo documento:
sono pubblicati con la release in `SHA256SUMS.txt` e in `CHANGELOG.md`.
