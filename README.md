<p align="center">
  <img src="docs/screenshots/github-banner.png" alt="Siderale Drive — a Windows drive backed by your private Telegram channels" width="840">
</p>

# Siderale Drive

**A normal Windows drive letter (default `S:`) whose files live inside your own private Telegram channels.**

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24783369.svg)](https://doi.org/10.5281/zenodo.24783369)

`v1.1.0` · Windows 10/11 (64-bit) · source code MIT · personal, experimental project

▶️ **Video:** [watch the presentation on YouTube](https://youtu.be/NFIrrzzNXeQ) · **Italiano:** [README italiano](README.it.md) · **User manual:** [Italiano](docs/MANUALE_IT.md) · [English](docs/MANUAL_EN.md)

> Siderale Drive uses the official Telegram API and is an independent project. It is **not affiliated with, endorsed by or associated with Telegram**.

---

## What it is, in one minute

Imagine a USB stick that lives inside Telegram.

- In File Explorer you see a real drive, `Siderale Drive (S:)`, just like a USB stick or an external disk.
- You copy files into `S:`. Siderale Drive cuts them into small pieces (16 MiB), sends them to a **private channel that belongs to you**, and writes down what it stored.
- When you open a file again, Siderale Drive picks up the pieces and gives you the file back, unchanged.
- If you want, you can turn on the **padlock** (encryption) with a passphrase: files are scrambled on your PC *before* they leave, so Telegram only sees meaningless data.
- The footprint of the app on the internet is only Telegram: no project servers, no accounts, no telemetry.

That's it: a familiar drive letter, with your own Telegram space behind it.

### What it is not

- **Not a replacement for Telegram.** To read chats and messages, keep using Telegram.
- **Not a cloud service.** There are no servers, subscriptions or accounts to create with the author.
- **Not a backup service.** It is personal storage; keep important files copied elsewhere too.
- **Not a shared or team drive.** It is meant for the **same person** on **their own PCs**.

## What it can do

- **A real drive letter.** Default `S:`, changeable from `E:` to `Z:`. It works in Explorer, Office, media players and command-line tools.
- **Your own private Telegram channels.** The app creates a private channel (default name `Siderale Drive`) and stores files there as Telegram documents. Optionally, one dedicated channel per top-level folder.
- **"Unlimited" space, honestly shown.** Telegram does not declare a total storage quota, so the app shows **used bytes** and the label **Unlimited** — it does not invent a capacity. The 50 GB warning is a configurable **responsible-use reminder**, not a Telegram limit.
- **Big files split into parts.** Files are split into 16 MiB messages and reassembled automatically. Telegram accepts up to 2000 MiB per message (free accounts) or 4000 MiB (Premium); the app chunks files for you.
- **Video streaming and thumbnails.** The drive reads only the Telegram byte ranges it needs, so seeking a video or generating a thumbnail does not download the whole file.
- **Optional AES-256 encryption with a passphrase.** Files are encrypted on your PC (AES-256-GCM, scrypt key derivation) before upload. You also get a **recovery key** to export.
- **Complete deletion.** Delete from the Drive page (row, menu, details panel, multi-selection), with a confirmation that shows names, count and size; if Telegram cannot delete immediately, the deletion stays **pending** and is retried automatically. You can also delete transfers from the Transfers page and clear the log and transfer history in Settings.
- **Several PCs, one owner.** The same Telegram account on another PC reads the same index and files, with conflict handling that never silently deletes one of two same-named copies.
- **Sign in with a QR code from your phone.** The Windows session is stored encrypted with Windows DPAPI; a phone number + code login (and two-step password) is available as an alternative.
- **Encrypted session, no plaintext.** In the production build the session is saved only through Windows DPAPI. If Windows cannot protect it, the session is not stored.

## What it is for — and when NOT to use it

**It is for:**

- keeping a personal archive of files you already own;
- moving files between your own PCs using your Telegram account;
- trying an experiment that turns Telegram space into a real Windows drive;
- people who accept that this is a personal project without a support contract.

**Do NOT use it:**

- as the **only copy** of important data;
- for **bulk, automated or mass uploads**;
- as **shared or team storage** for several people;
- for data you cannot afford to lose if the passphrase *and* recovery key are lost;
- as a Telegram client replacement;
- on macOS or Linux (it is Windows-only);
- if you are not willing to accept that Telegram may rate-limit or restrict accounts that use the API heavily.

## Requirements

| Requirement | Details |
| --- | --- |
| Operating system | Windows 10 or Windows 11, 64-bit |
| Disk | about 250 MB for the application, plus free space for the local cache and the upload staging area (configurable in Settings) |
| Connection | internet access to reach Telegram |
| Account | a Telegram account (free or Premium); per-message file limits depend on the plan |
| Permissions | no administrator rights for the app itself; **one** UAC confirmation to install the WinFsp driver (needed only for the drive letter) |

Linux and macOS are **not** supported: WinFsp is a Windows component and the app is packaged for Windows x64.

## What to expect: real speed

Siderale Drive is as fast as Telegram lets it be. With a real account we measured **about 1–1.7 MB/s** (a 2.2 GB file took about 20 minutes to upload). Speeds shown in the presentation video come from a simulated test and are higher. Actual speed depends on your connection and on Telegram's servers and is not guaranteed. It is comfortable for documents, photos and videos you watch while they stream; it is not a replacement for a local disk or a backup service.

## Installation, step by step

1. **Download the release files** (installer and portable) and, when published, verify their SHA-256 hashes against `SHA256SUMS.txt`.
2. **Run the installer** `Siderale-Drive-Setup-1.1.0.exe` (recommended) or the portable `Siderale-Drive-Portable-1.1.0.exe`.
   - The installer is **per-user** and does not require administrator rights for the application. It keeps your data on upgrade.
   - The portable version stores everything in a `SideraleDriveData` folder **next to the executable**; you can move or delete that folder as a unit.
3. **SmartScreen warning:** the executables are not code-signed, so Windows may show *"Windows protected your PC"*. Check that the file comes from the official release and matches the published hash, then choose **More info → Run anyway**.
4. **Install WinFsp** when the app asks: the app ships the official, unmodified WinFsp MSI and installs it only after your consent and the Windows UAC prompt. Without WinFsp the app still works, but the drive letter cannot be mounted.
5. **Sign in** (next sections), open the **Drive** page and press **Mount**.

Upgrading from 1.0.x: close the app, run the new installer over the existing installation (or replace the portable executable) and reopen it. Your data in `%APPDATA%\Siderale Drive` (installed) or `SideraleDriveData` (portable) is preserved; 1.1.0 does not change the data format.

More details: [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md).

## Create your Telegram `api_id` (my.telegram.org)

Siderale Drive talks to Telegram as an application, so it needs its own `api_id` and `api_hash`. These are **application credentials**, not your Telegram password. This guide never shows real keys: they are yours and must stay secret.

1. Open <https://my.telegram.org/apps> in a browser.
2. Sign in with your Telegram phone number; the confirmation code arrives inside the Telegram app.
3. Fill in the form, for example:
   - **App title:** `Siderale Drive`
   - **Short name:** `siderale` (lowercase letters and digits)
   - **Platform:** Desktop
   - **Description:** `Personal Windows drive backed by my own private Telegram channels`
4. Save and copy the two values shown:
   - **`api_id`** — a number;
   - **`api_hash`** — 32 hexadecimal characters.
5. In Siderale Drive, on the sign-in screen, press **Enter API credentials** and paste them (or use Settings → Advanced after signing in). They are stored encrypted with Windows DPAPI in `credentials.bin` and take precedence over any credentials bundled in the build.

> Keep `api_id`/`api_hash` private: they identify the application you registered. Never commit them to a repository, never share screenshots that show them, and do not use someone else's credentials.

If the build already includes the author's credentials (bundled at build time from `.env.local` or environment variables, never committed), you can sign in directly. If the build has no bundled key, the sign-in screen shows a notice and the form above is exactly what you need — no rebuild required.

## First sign-in with the QR code

1. On the sign-in screen choose the interface language (Italian or English; `Auto` follows Windows).
2. Open Telegram on your phone → **Settings → Devices → Link Desktop Device** (the path can vary slightly between Telegram versions).
3. Scan the QR code shown by Siderale Drive and confirm on the phone.
4. If your account uses two-step verification, enter the password when asked.
5. That's it: the session is saved encrypted on this PC (Windows DPAPI) and restored at the next start.

Alternative: the **Phone number** tab (international prefix, then the code, then the two-step password if enabled). If the code does not arrive, use **Resend**; if you see `E_FLOOD_WAIT`, wait the indicated time.

If encryption is enabled and the vault is **locked**, the app asks for the passphrase at startup before it can read encrypted files and mount the drive.

**Sign out** from Settings → Account (or the account menu) when you want to revoke this PC's session: the drive is unmounted, the server-side logout is attempted, the local session is deleted and the app returns to the QR screen; API credentials, index and settings are kept.

## Everyday use

- **Mount / unmount** from the Drive page, the status bar or the tray menu. With **Mount at startup** enabled, the drive mounts after sign-in.
- **Copy files** with Explorer: uploads are staged locally first and uploaded when the file is closed. Very large files need free disk space for the staging area until the upload completes.
- **Open, preview and stream.** Windows generates thumbnails and media players read the file through the drive; measured results are good for unencrypted files, but they depend on your account, network and Telegram limits. Encrypted files are read whole and cannot be previewed outside Siderale Drive.
- **Rename, move, copy** as in any folder.
- **Delete** from the Drive page (row action, row menu, details panel or multi-selection), or with `Del` in Explorer. A confirmation shows what will be deleted (name, number of items, size) and warns that the deletion is **permanent**. Files go to the Telegram channel's deletion queue and disappear from the index right away; see [Deletion](#deletion-is-complete-and-honest) below.
- **The list updates itself** after changes made in Explorer or by another PC; a manual **Refresh** button is always available.
- **Transfers** page: pause, resume, cancel, retry, and in 1.1.0 an **Actions** column with **Delete** (delete the archived file and remove the entry) or **Cancel and delete** for in-progress/queued transfers (stops the transfer, deletes the uploaded parts, removes the entry); **Clear completed** removes finished entries from the list.
- **Sync → Check for changes now** pulls the newest index copy from the channel, merges it, pushes your pending changes and reports the generation. It is not the same as **Rescan** (which re-reads Telegram media read-only) and it is safe offline.
- **Tray:** closing the window can minimise the app to the tray (default) while the drive stays mounted; **Quit** is always available, even before sign-in.
- **Settings** covers language, drive letter, auto-mount, start with Windows, minimise to tray, device name, cache size (default 8 GiB), staging size (default 24 GiB), upload/download concurrency, upload speed limit, used-space reminder (default 50 GB), channel name, per-folder channels, encryption, recovery key, API credentials, sign-out and quit.

## Encryption (the padlock)

Encryption is **optional** and independent from Telegram:

- **What it does:** files are encrypted on your PC with **AES-256-GCM** (scrypt key derivation) *before* upload; Telegram stores only opaque data. The Telegram transport also uses the project's original MIT AES/IGE implementation.
- **How to enable it:** Settings → Security → **Enable encryption** (or the first-run onboarding). Choose a passphrase of at least 8 characters and confirm it. The app shows the key fingerprint.
- **Recovery key:** export it from Settings → Security (or onboarding). It is saved as a JSON file **where you choose**, for example on a USB stick, through the native Save dialog. It contains key material in clear text: keep it **offline**, treat it like a password, do not email it and do not leave it on the PC you want to protect. The app warns you that it is offline data and, if an old recovery-key file is found in the data folder, it warns you and offers to remove it.
- **If the vault is locked at startup** (encryption enabled but no passphrase in memory), the app asks for the passphrase before using encrypted files or mounting the drive.
- **The risk, in capital letters:** **if you lose both the passphrase and the recovery key, the encrypted files are unrecoverable.** There is no reset, no backdoor, no server-side recovery.
- **Scope:** encryption applies to files uploaded while it is enabled. Files already stored unencrypted stay unencrypted. Disabling encryption is refused while encrypted files exist.
- Encrypted files cannot be opened in the Telegram app and are read as whole chunks, so seeking encrypted video is slower.

## Deletion is complete and honest

1.1.0 closes the biggest gap of earlier versions: deleting a file is now a first-class action, not just a WebDAV side effect.

- **Where:** from the **Drive** page (row action, row menu, details panel, multi-selection), from Explorer with `Del`, and from the **Transfers** page for transfer entries. Every deletion asks for confirmation, showing the file name or number of selected items and their size.
- **What happens:** the file leaves the index immediately (it disappears from the drive), and the Telegram messages that make up the file are deleted **on Telegram** as well. There is **no trash**: the operation is permanent.
- **If Telegram cannot delete immediately** (offline, flood-wait, temporary error), the deletion stays **pending**: the app shows it in a banner/state, keeps retrying automatically (also after a restart), and tells you the pending count and the last error. The file remains hidden from the drive while the cleanup is pending.
- **Local cleanup:** the read cache, the upload staging area and the transfer history for the deleted file are cleaned too, so the local disk does not keep a copy.
- **Privacy of deletions:** the index records **anonymous tombstones** (no file name, size or hash), just enough to propagate the deletion to your other PCs; they are cleaned up automatically after 7 days.
- **Transfer history and logs:** Settings → Security → **Clear log and history** removes the local log and the finished transfer history (active jobs and pending deletions are kept; you can also clear from the Log/Transfers pages where available).

Honest limits: Telegram performs the actual deletion asynchronously and can slow it down with flood-waits, so "pending" is normal for a while; on a very large deletion the local SSD is used for staging/cache and the retries may keep writing for a while. Deleting a file does not delete the channel, and files stored in other Telegram channels of your account are not touched.

## Several PCs, one owner

- Install Siderale Drive on another PC and sign in with the **same Telegram account** and the same vault (passphrase or imported recovery key) for encrypted files.
- The index is stored both locally and in the drive channel; changes appear on the other PC typically **within about one minute**, or immediately with **Sync → Check for changes now**.
- If two PCs create the same name in the same folder, **both copies are kept**: the losing copy is renamed with a `(conflitto <date>)` suffix. Nothing is silently deleted.
- Deletions propagate to the other PCs through the anonymous tombstones described above.
- The drive is intended for **one writer at a time**: avoid editing the same file on two PCs simultaneously.

**Honest status:** the multi-PC path is covered by two-index automated tests and a ready-to-run guide, but the **real two-PC test has not been executed on a second PC** (no consent at test time); [docs/PROVA_DUE_PC.md](docs/PROVA_DUE_PC.md) is the procedure, not a test report.

## Privacy and local data

- **No telemetry, no analytics, no crash reports, no update pings, no project servers.** The only outbound connections are to the Telegram API; the mount plumbing is a loopback WebDAV server bound to `127.0.0.1`.
- **Logs are anonymous in 1.1.0:** they no longer contain file names or paths (legacy log files are wiped on the first 1.1.0 start) and keep only what is useful to diagnose (operation, error code, status, duration). Sensitive values are redacted.
- **Session and API credentials** are encrypted with Windows DPAPI. The session is **never written in plaintext**; the production build has no plaintext-session fallback.
- **External links** are allowlisted to Telegram documentation hosts and open only when you click them.
- **Local data** lives in `%APPDATA%\Siderale Drive` (installed) or `SideraleDriveData` next to the executable (portable): settings, index, cache, staging, logs, session, vault descriptor. Nothing is written into the repository.
- Without encryption, files are ordinary Telegram documents and are **technically accessible to Telegram**. With encryption, the content is unreadable without your passphrase or recovery key.

Details: [SECURITY.md](SECURITY.md) · [docs/USO_RESPONSABILE.md](docs/USO_RESPONSABILE.md).

## Short FAQ

- **Is it free?** Yes. Source code is MIT; you use your own Telegram account and space.
- **Do I need my own `api_id`?** Only if the build has no bundled key. The sign-in screen lets you enter your own credentials; no rebuild needed.
- **Where do files go?** Into a private channel created in your own Telegram account; the app never sends them to project servers.
- **What if I lose the passphrase?** Encrypted files become unreadable unless you have the exported recovery key. Export it and keep it offline.
- **Is it a backup?** No. Keep copies of important files elsewhere; deletion is permanent and there is no trash.
- **Does it work without WinFsp?** The app works, but the drive letter cannot be mounted.
- **Can I use two PCs?** Yes, same account (and same vault for encrypted files); see the honest status above.
- **Why does Windows SmartScreen warn me?** The executables are unsigned.
- **Does Telegram see my files?** Without encryption, yes (they are normal documents). With encryption, no, but losing the passphrase and recovery key means losing the files.
- **What happens to "unlimited"?** Telegram does not declare a total quota; the app shows used bytes and **Unlimited**, with a configurable reminder. It is not a guarantee against account limits.

The full bilingual FAQ is in [docs/FAQ.md](docs/FAQ.md).

## Responsible use

> **Siderale Drive is a personal, experimental project. Use it moderately and at your own risk.**
>
> - It is **not a backup service**: always keep a copy of important files elsewhere.
> - Telegram may **rate-limit, restrict or suspend** accounts that use the API intensively or unusually; only you are responsible for your account.
> - "Unlimited" in the UI does not mean unlimited tolerance from Telegram: keep usage personal and moderate.
> - Without encryption, files are stored as ordinary Telegram documents and are **technically accessible to Telegram**.
> - With encryption, losing the passphrase **and** the recovery key means losing the files.
> - The software is provided **without warranty of any kind**.
> - It is **not affiliated with Telegram** and uses the official API.

Read the full notice: [docs/USO_RESPONSABILE.md](docs/USO_RESPONSABILE.md).

## Project status and honest limits (1.1.0)

Siderale Drive 1.1.0 is a **maintenance and completion release of a personal prototype**, not a production product.

- **New in 1.1.0:** complete deletion (Drive page actions, multi-selection, details panel, transfer deletion, confirmations, pending state and retries, local cleanup, anonymous tombstones), anonymous logs, "Clear log and history", recovery-key export through the native **Save as** dialog to a path you choose (never into the app data folder) with offline warning and legacy-file handling, startup passphrase prompt for a locked vault, `SPDX-License-Identifier: MIT` headers on the source files, and a production build with no plaintext-session fallback.
- **Automated tests (final, 2026-12-03):** **162/162 unit/integration** (including 18 new tests on deletion/privacy, session/vault, recovery and UI wiring) and **105/105 mount/WebDAV**. End-to-end local-test deletion/privacy: **22/22** (`artifacts/e2e-110.json`) — delete a file from the Drive page, a folder recursively, a multi-selection, a completed transfer, cancel+delete an in-progress transfer, `DELETE` from File Explorer, logs without names, anonymous tombstones, staging cleanup, clear log/history.
- **Real-account deletion test (done by the owner):** **3 MB uploaded** (3 × 1 MB) and **all three files deleted** — one from the Drive page, one from the Transfers page, one from File Explorer via `S:`. The Telegram channel went from 1 base message to 4 after upload and back to 2 after deletion; none of the 3 test files is present. Final state: index `active=0`, **21 anonymous tombstones**, staging clean, transfer history and log without names; the session was left active and `S:` mounted and empty. Total uploaded for this release: **3 MB** (within the 50 MB test limit). The test used the existing session: no logout/login on the real account.
- **Not executed / limited:** encryption and vault behaviour are verified only in an isolated `--local-test` instance (mock storage), **not on the real account**; the **real two-PC test was not executed on a second PC** (guide only); the official Telegram **Test DC** remains **blocked** at the test-sign-in step (`auth.sendCode` succeeds, sign-in with the reserved test numbers returns `PHONE_CODE_INVALID`; the only official source consulted is <https://core.telegram.org/api/auth#test-accounts>, test numbers `99966XYYYY`, code `XXXXX`, X in 1..3).
- **Other limits:** Windows 10/11 x64 only; unsigned binaries (SmartScreen); no auto-update; WinFsp must be installed separately with consent; Telegram per-message limits apply; thumbs/streaming speeds depend on account, network and cache; encrypted files cannot be previewed outside Siderale Drive; one writer per drive at a time; deletion has no trash; local SSD space is needed for cache/staging; the secure overwrite of local staging is best-effort on SSD/NTFS (encryption is the real protection) and the final retention of deleted data on Telegram's servers is decided by Telegram and cannot be verified by the app.
- **Full evidence:** the 1.1.0 test report — [TEST_REPORT_1.1.0.md](docs/TEST_REPORT_1.1.0.md).

**Keep a copy of anything important. Do not use Siderale Drive as the only copy of your data.**

## License, brand and notices

- **Source code:** MIT — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
- **Copyright:** © 2026 Ismaele Ballarin.
- **Brand and visual assets:** the name "Siderale Drive", the logo, the icons and the graphics under `assets/brand`, and the screenshots under `docs/screenshots` are **All Rights Reserved**; they are **not** covered by the MIT license. Modified redistributions must use a different name and different visual assets. See [TRADEMARK.md](TRADEMARK.md).
- **Third-party components:** Electron, Chromium, Node.js, React, GramJS, qrcode, rclone and WinFsp keep their own licenses; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The production dependency tree contains no GPL/AGPL code: the GPL AES package previously pulled in by GramJS was replaced by the project's original MIT implementation in `vendor/aes-ige`.
- **Telegram:** "Telegram" is a trademark of its respective owner. This project uses the official API and is not affiliated with Telegram.
- **Clean room:** no code was copied from other Telegram-drive projects; the implementation was written from the public Telegram API documentation and the third-party libraries listed above.
- **AI assistance:** developed with AI assistance — Claude as technical supervisor, DeepSeek for development and testing (see [AUTHORS](AUTHORS)).

## Author and how to cite

**Ismaele Ballarin** — [github.com/skypesuite](https://github.com/skypesuite)

If you use or mention Siderale Drive, please cite it:

- machine-readable citation: [CITATION.cff](CITATION.cff);
- Zenodo metadata: [.zenodo.json](.zenodo.json);
- Zenodo DOI (all versions): [10.5281/zenodo.24783369](https://doi.org/10.5281/zenodo.24783369) · version 1.1.0: [10.5281/zenodo.24783370](https://doi.org/10.5281/zenodo.24783370);
- Software Heritage: permanent archive of the source code ([archive.softwareheritage.org](https://archive.softwareheritage.org/browse/origin/?origin_url=https://github.com/skypesuite/siderale-drive)).

Project history and decisions: [docs/COME_E_STATO_COSTRUITO.md](docs/COME_E_STATO_COSTRUITO.md).

## Links and documentation

| Link / document | Content |
| --- | --- |
| GitHub repository | [github.com/skypesuite/siderale-drive](https://github.com/skypesuite/siderale-drive) |
| YouTube channel | [Presentation video on YouTube](https://youtu.be/NFIrrzzNXeQ) |
| [docs/MANUALE_IT.md](docs/MANUALE_IT.md) | Italian user manual, step by step |
| [docs/MANUAL_EN.md](docs/MANUAL_EN.md) | English user manual, step by step |
| [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md) | Install / upgrade / uninstall / portable guide (IT/EN) |
| [docs/PROVA_DUE_PC.md](docs/PROVA_DUE_PC.md) | Two-PC test procedure (IT, guide only — not executed) |
| [docs/DEV_GUIDE.md](docs/DEV_GUIDE.md) | Developer guide: build, tests, repository layout |
| [docs/FUNZIONI_UI.md](docs/FUNZIONI_UI.md) | UI feature inventory (IT) |
| [docs/FAQ.md](docs/FAQ.md) | Bilingual FAQ |
| [docs/USO_RESPONSABILE.md](docs/USO_RESPONSABILE.md) | Responsible-use notice (IT/EN) |
| [docs/COME_E_STATO_COSTRUITO.md](docs/COME_E_STATO_COSTRUITO.md) | History 1.0.0 → 1.1.0, bugs found and fixed, architecture, decisions |
| [docs/aes-ige.md](docs/aes-ige.md) | MIT AES/IGE/CTR shim: correctness evidence and benchmarks |
| [docs/telegram-layer.md](docs/telegram-layer.md) | Telegram layer design notes |
| [docs/mount-architecture.md](docs/mount-architecture.md) | Windows mount architecture and security model |
| [SECURITY.md](SECURITY.md) | Security policy and threat model |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Bundled components, versions, licenses |
| [CHANGELOG.md](CHANGELOG.md) | Release history |
| [TEST_REPORT_1.1.0.md](docs/TEST_REPORT_1.1.0.md) | 1.1.0 test report: suites, e2e and real-account deletion evidence *(published with the release)* |
| [CITATION.cff](CITATION.cff) · [.zenodo.json](.zenodo.json) | Citation and Zenodo metadata |

---

## Italiano

**Siderale Drive** monta una vera unità di Windows (lettera predefinita `S:`) e archivia i file nei tuoi canali Telegram privati: indice locale, file grandi divisi in parti da 16 MiB, streaming video, cifratura AES-256 opzionale con passphrase, eliminazione completa con retry, uso su più PC dello stesso proprietario e accesso con QR dal telefono.

**Siderale Drive usa l'API di Telegram ed è un progetto indipendente, non affiliato a Telegram.**

Leggi il [README italiano completo](README.it.md), il [manuale utente](docs/MANUALE_IT.md), la [FAQ](docs/FAQ.md) e le [avvertenze sull'uso responsabile](docs/USO_RESPONSABILE.md).

> **Stato 1.1.0.** Release di completamento del prototipo personale: eliminazione definitiva con stato «in sospeso» e retry automatico, log anonimi, esportazione della chiave di recupero su percorso scelto, richiesta della passphrase all'avvio con caveau bloccato. L'eliminazione reale è stata provata dal proprietario; cifratura verificata solo su istanza `--local-test`; prova su secondo PC reale non eseguita; Test DC ufficiale bloccato (`PHONE_CODE_INVALID` al passaggio di accesso, fonte <https://core.telegram.org/api/auth#test-accounts>). Dettagli in [Stato del progetto e limiti](#project-status-and-honest-limits-110) e [docs/COME_E_STATO_COSTRUITO.md](docs/COME_E_STATO_COSTRUITO.md).
