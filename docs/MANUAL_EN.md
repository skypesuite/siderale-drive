# User manual — Siderale Drive 1.1.0

**Siderale Drive uses the Telegram API and is an independent project, not affiliated with Telegram.**

This manual is written for people who use Siderale Drive without being developers: it explains how to install it, sign in, mount the drive and manage files, with attention to the risks of use and encryption.

> **What's new in 1.1.0.** Deletion is now a complete, visible action: from the Drive page (row, menu, details panel, multi-selection), from File Explorer and from the Transfers page, with confirmations that show names, item count and size. If Telegram cannot delete immediately (offline or flood-wait), the deletion stays **pending**, is retried automatically even after a restart, and the state is visible in a banner. Settings → Security has **Clear log and history** and the recovery key can be exported **to a path you choose** (for example a USB stick) with an offline-storage warning; at startup, if encryption is enabled and the vault is locked, the app asks for the passphrase immediately. Logs and index "tombstones" are now **anonymous** (no file names, paths, sizes or hashes). The 1.0.2 features remain (real-time list, "Check for changes now", fast streaming/thumbnails, account sign-out, recovery-key export from the unlocked app) as do the 1.0.1 fixes (real Telegram store attached, translated errors with hints, used-space-only UI with **Unlimited**, DPAPI-only session, external-link allowlist, real settings, constant window title).

> **Testing status (1.1.0).** Final automated tests (2026-12-03): **162/162 unit/integration** (including 18 tests on deletion/privacy, session/vault, recovery and UI wiring) and **105/105 mount/WebDAV**; end-to-end on a `--local-test` instance for deletion/privacy: **22/22** (`artifacts/e2e-110.json`). **Real deletion: tested by the owner** on a real Telegram account: **3 MB uploaded** (3 × 1 MB files), **all three deleted** — one from the Drive page, one from the Transfers page, one from File Explorer. The Telegram channel went from 1 base message to 4 after upload and to 2 after deletion, with no test files left. Final state: index `active=0`, **19 anonymous tombstones**, staging clean, history and log without names; the session stayed active and `S:` was mounted and empty. Total uploaded in this release: **3 MB** (within the 50 MB limit); the test used the existing session, with no logout/login. **Encryption and vault: verified only in an isolated `--local-test` instance** with mock storage (5/5 checks: enable, locked after restart, startup prompt, unlock, mount), **not on the real account**. **Real two-PC test: not executed** (no consent); [PROVA_DUE_PC.md](PROVA_DUE_PC.md) is a ready procedure, not a test report. **Official Telegram Test DC: blocked** at the test-sign-in step (`auth.sendCode` succeeds, sign-in with the reserved test numbers returns `PHONE_CODE_INVALID`); the only official source consulted is <https://core.telegram.org/api/auth#test-accounts> (numbers `99966XYYYY`, code `XXXXX`, X in 1..3). Evidence and details are in the [1.1.0 report](TEST_REPORT_1.1.0.md).

> **Read these warnings first**
>
> - Siderale Drive is a **personal, experimental project**. It is not a backup service and does not replace a copy of your data.
> - Telegram may rate-limit or suspend accounts that use the API intensively or unusually. You use it at your own risk.
> - Without encryption, files are ordinary Telegram documents and are **technically accessible to Telegram**.
> - With encryption, **if you lose the passphrase and the recovery key the files are unrecoverable**.
> - The software is provided **without warranty of any kind**. Always keep a copy of important files somewhere else.
>
> The full notice is in [USO_RESPONSABILE.md](USO_RESPONSABILE.md).

## Contents

1. [What Siderale Drive is](#1-what-siderale-drive-is)
2. [Requirements](#2-requirements)
3. [Installation](#3-installation)
4. [First run and sign-in](#4-first-run-and-sign-in)
5. [The interface](#5-the-interface)
6. [Mounting the drive](#6-mounting-the-drive)
7. [Working with files](#7-working-with-files)
8. [Transfers](#8-transfers)
9. [Sync](#9-sync)
10. [Encryption](#10-encryption)
11. [Settings](#11-settings)
12. [Multiple PCs](#12-multiple-pcs)
13. [Space and warnings](#13-space-and-warnings)
14. [Local data and privacy](#14-local-data-and-privacy)
15. [Common problems and error codes](#15-common-problems-and-error-codes)
16. [Uninstall](#16-uninstall)
17. [Responsible use](#17-responsible-use)
18. [FAQ](#18-faq)
19. [Glossary](#19-glossary)

---

## 1. What Siderale Drive is

Siderale Drive is a Windows program that creates a **real drive** (usually `S:`) and fills it with the files kept in **your own private Telegram channels**.

In practice:

- open File Explorer and see `Siderale Drive (S:)` like any other disk;
- copy files there: the app splits them into 16 MiB parts, sends them to your private Telegram channel and keeps an index of what has been stored;
- when you open a file again, the app reassembles the parts transparently;
- if you enable encryption, files are encrypted on your PC before leaving it, so Telegram only sees unreadable data;
- you can **delete** files from the drive (or entries from the Transfers page) with a confirmation: the deletion is permanent and, if Telegram is unreachable, it stays pending and is retried automatically.

Siderale Drive is **not**:

- an alternative Telegram client: keep using Telegram for messages;
- a cloud service: there are no project servers, subscriptions or accounts to create;
- a backup system: it is a convenient way to use your Telegram space as a working drive, with the limits described in this manual.

![Sign-in screen](screenshots/login.png)

## 2. Requirements

| Requirement | Details |
| --- | --- |
| Operating system | Windows 10 or Windows 11, 64-bit |
| Disk space | about 250 MB for the app, plus space for cache and pending uploads (see Settings) |
| Network | internet access to reach Telegram |
| Account | a Telegram account (free or Premium) |
| Permissions | no administrator rights for the app; **one UAC confirmation** to install WinFsp, the component that creates the drive letter |

Without a Telegram account you cannot use Siderale Drive: the app does not create accounts and has no service of its own.

## 3. Installation

Download the release files:

- `Siderale-Drive-Setup-1.1.0.exe` — regular installer (recommended);
- `Siderale-Drive-Portable-1.1.0.exe` — portable version.

If possible, verify the SHA-256 hashes published with the release (`SHA256SUMS.txt`; see [INSTALL_GUIDE.md](INSTALL_GUIDE.md)).

If you are **upgrading from 1.0.0, 1.0.1 or 1.0.2**, close the app and any running transfers first: the upgrade keeps your local data in `%APPDATA%\Siderale Drive` (or `SideraleDriveData` for the portable build). Old log files are removed at first start (the new log format is anonymous) and a legacy recovery-key file found in the data folder is reported and can be removed.

### 3.1 Installer

1. Double-click `Siderale-Drive-Setup-1.1.0.exe`.
2. If Windows shows a SmartScreen warning, see 3.3.
3. Choose the installation folder if you want and complete the wizard. The installer is **per-user** and does not require administrator rights for the app.
4. Launch Siderale Drive from the Start menu or the desktop shortcut.

### 3.2 Portable

1. Double-click `Siderale-Drive-Portable-1.1.0.exe`.
2. The app stores data in a `SideraleDriveData` folder **next to the executable**. Move the executable and that folder together to move everything; delete both to delete the local data.

The portable build is useful to try the app without installing it. The installer is recommended for daily use.

### 3.3 Windows SmartScreen

The executables are digitally unsigned, so Windows may show:

> Windows protected your PC — Unknown app

If you downloaded the file from the official release and the hash matches:

1. click **More info**;
2. click **Run anyway**;
3. continue with the installation.

If you are not sure where the file came from, **do not run it**: download it again from the official release and compare the hash.

### 3.4 WinFsp: the component that creates the drive letter

To create a real drive letter, Windows needs the **WinFsp** driver. Siderale Drive ships the official WinFsp package and installs it only with your consent:

1. Open the **Drive** page. If WinFsp is missing, a panel shows the **Install component** button.
2. Click it and read the message: it explains that an official open-source kernel driver from the WinFsp project will be installed.
3. Confirm the Windows prompt (UAC). This is the only time administrator permission is needed.
4. Wait for the installation to finish. If it reports success, the drive letter is available.

If you **decline**:

- the app keeps working: sign-in, file list, transfers, sync and settings remain usable;
- you **cannot mount the drive letter**, so File Explorer cannot be used as a disk.

You can retry at any time from the same page. The app never installs anything silently.

> WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos — <https://github.com/winfsp/winfsp>. WinFsp is licensed under GPLv3 with a FLOSS exception; this is the official unmodified installer, not linked into Siderale Drive. Details in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

## 4. First run and sign-in

### 4.1 Language

On the sign-in screen you can switch language (Italian/English). With **Automatic** the app follows the Windows language. You can change it later in Settings → General.

### 4.2 QR code sign-in (recommended)

1. Open Telegram on your phone.
2. Go to **Settings → Devices → Link Desktop Device** (the exact path may vary by Telegram version and platform).
3. Scan the QR code shown by Siderale Drive.
4. Confirm on the phone.

The code regenerates by itself after about 30 seconds; if it expires, use **Refresh code**. If your account has two-step verification enabled, you will be asked for the password after scanning: enter it on the screen that appears.

### 4.3 Phone number sign-in (alternative)

1. Choose the **Phone number** tab.
2. Enter the number with the international prefix, for example `+44 7700 900123`, and click **Send code**.
3. Enter the code you received from Telegram and click **Verify**.
4. If two-step verification is enabled, enter the password and click **Sign in**.

If the code does not arrive, check the number and retry with **Resend**. If you get `E_FLOOD_WAIT`, wait a few minutes: Telegram has temporarily limited attempts.

### 4.4 Session, passphrase and sign-out

- The session is saved **on this PC only**, encrypted with Windows DPAPI; you do not need to sign in again on the next start.
- The session is **never saved in plaintext**. The production build has no plaintext fallback: if Windows cannot protect it (DPAPI unavailable), the app does not persist it and you will sign in again on the next start: this is a security choice, not an error.
- **Locked vault at startup (1.1.0).** If encryption is enabled but the vault is locked (the passphrase is not in memory), the app asks for the passphrase at startup, before mounting the drive or reading encrypted files. You can postpone with **Later**, but until you unlock the vault encrypted files stay inaccessible.
- **Quit** closes the app: if the drive is mounted it is unmounted and running transfers are paused. It does **not** revoke the Telegram session.
- **Sign out of Telegram account** (Settings → Account or the bottom-left account menu, confirmation required; since 1.0.2) is the action that actually unlinks the account: unmounts `S:`, detaches the store, attempts server-side logout, clears the local session and returns to sign-in/QR. **API credentials, index and settings are kept**; signing in again needs a new QR. It is available from Settings → Danger zone (Quit remains the tray action).

### 4.5 “Telegram API not configured” notice

Siderale Drive must be registered as an application with Telegram: it needs an `api_id` and `api_hash` created at <https://my.telegram.org/apps>. On a build **without a bundled key** the app shows:

> Telegram API not configured

with the **How to get an api_id** button and the **Enter API credentials** button.

1. Click **Enter API credentials**.
2. Enter `api_id` (number) and `api_hash` (32 hex characters) and click **Save credentials**.
3. After saving, close the dialog and click **Regenerate QR code**: sign-in now works.
4. Credentials are stored encrypted with DPAPI in `credentials.bin` and take precedence over bundled ones. You can also edit or remove them in **Settings → Advanced** after signing in.

This means **the release build does not need to be rebuilt** to use your own credentials.

### 4.6 First-run onboarding

On the first sign-in a short onboarding appears:

1. **Welcome**: explains what the app does;
2. **Security**: you can enable encryption now with a passphrase (at least 8 characters) or choose **Not now**;
3. **Recovery key**: if you enable encryption, export the recovery key choosing the destination yourself (a USB stick is a good choice) and keep it outside the PC.

You can complete or change everything later from Settings.

## 5. The interface

After signing in, the sidebar contains:

| Item | What it contains |
| --- | --- |
| **Drive** | Drive status, mount/unmount, space usage, folder/file list, details of the selected file |
| **Transfers** | Uploads and downloads with progress, speed, ETA and actions |
| **Sync** | Selection of channels to index read-only, scan status |
| **Settings** | General, drive & cache, performance, security, sync, advanced |
| **Log** | App activity, warnings and errors (with export) |
| **About** | Versions, license, warnings and manual shortcuts |

The **status bar** at the bottom shows the Telegram connection, drive state, used space (with the **Unlimited** label) and transfer speed. You can change page from the window header; `Ctrl+1…6` works as a shortcut. The **window title is always “Siderale Drive”**; the current page is shown in the app title bar.

You can change the language at any time from the sign-in screen or from Settings → General; it applies immediately to the whole interface (labels, tray, error messages).

![Drive page](screenshots/en-drive.png)

### 5.1 Tray (notification area)

Closing the window keeps the app **running in the tray** by default and the drive mounted. The tray menu allows you to:

- **Open Siderale Drive**;
- **Open drive** (opens `S:` in File Explorer);
- **Mount drive** / **Unmount drive**;
- **Quit** (actually exits the app and unmounts the drive): it is available **at any time**, even before signing in or with the drive unmounted.

If you prefer closing the window to quit, turn off **Minimise to the notification area** in Settings → General.

### 5.2 Start with Windows and quitting

In Settings → General you can enable **Start with Windows**. With **Mount at startup** enabled (Settings → Drive & cache), the drive mounts automatically after sign-in.

To close the app at any time, use **Quit** in the tray menu or, after signing in, **Settings → Danger zone → Quit Siderale Drive** (confirmation is requested; if the drive is mounted it is unmounted and running transfers are paused).

## 6. Mounting the drive

1. Make sure you are connected to Telegram (status bar: **Connected**).
2. If WinFsp is not installed, install it as explained in 3.4.
3. Open the **Drive** page and click **Mount**.
4. Wait a few seconds: the button becomes **Unmount** and the drive appears in File Explorer.
5. Click **Open in File Explorer** to open the drive letter.

To **unmount**, click **Unmount** (or use the tray menu). Running transfers are paused and the drive disappears from File Explorer until the next mount.

If the chosen letter is already used, mounting fails: choose another letter in Settings → Drive & cache (from `E:` to `Z:`).

## 7. Working with files

Once the drive is mounted, use File Explorer as usual.

### 7.1 Copying files to the drive

1. Copy or drag files to the `S:` drive (or one of its folders).
2. The local copy is immediate; the upload to Telegram starts when the file is closed.
3. Check progress on the **Transfers** page. If you quit the app before it finishes, the upload resumes on the next start (parts already sent are not re-sent).

The **Drive** page keeps a real-time list that updates by itself (since 1.0.2, confirmed in 1.1.0): a copied file appears in the list after about 5.4 seconds (the rclone write-back/upload delay), a deletion disappears after about 0.33 seconds. The **Refresh** button is still available.

**Space needed:** until the file is uploaded, data stays in the staging folder on the local disk. Very large files need free disk space and time. If the disk is full you get `E_DISK_FULL`.

### 7.2 Opening and previewing files

- Double-click: the file is downloaded (if needed) and opened with the associated program.
- **Thumbnails** in File Explorer are generated by Windows by reading the file. Since 1.0.2 Telegram range reads are correct (4096-byte offsets, power-of-two limits, 1 MiB boundary) and unencrypted files are read only for the needed bytes: measured cold thumbnails were JPG 74 ms, PNG 6 ms, MP4 8 ms. Windows may cache thumbnails between runs, so numbers can vary. PDF has no Windows thumbnail provider on this PC (`0x8004B200`).
- **Streaming/seeking** of unencrypted video is fast even cold (measured with VLC on a 5.5-minute 720p MP4: start/seek 0 s ≈5.9 s, seek 150 s ≈7.4 s, seek 320 s ≈6.3 s, including VLC start and the first range fetch). The test PC had no default media player installed (only VLC/ffmpeg), so other players/networks may differ.
- **Encrypted** files can only be opened from Siderale Drive, not from the Telegram app, and are read as whole chunks (AES-GCM authenticates the full payload): seeking encrypted video is slower.

### 7.3 Renaming, moving, copying

From File Explorer: select, press `F2` to rename, drag to move, `Ctrl+C`/`Ctrl+V` to copy. Changes are recorded in the index and propagated to other PCs.

### 7.4 Deleting (since 1.1.0)

- From the **Drive** page: select the file or folder and use **Delete** on the row, in the row menu or in the **Details** panel; with multi-selection (`Ctrl`/`Shift`) you can delete several items at once.
- From **File Explorer**: select and press `Delete`; the operation goes through the same complete flow.
- From the **Transfers** page: the **Actions** column has **Delete** for completed, in-progress and queued transfers (see section 8).
- **Confirmation**: a dialog shows the file name (or the number of selected items) and the size, and warns that the deletion is **permanent**. You can cancel.
- **What happens**: the file leaves the index immediately (it disappears from the drive) and the Telegram messages that make up the file are deleted. The read cache, the staging area and the transfer history of the file are cleaned too.
- **If Telegram is unreachable** or answers with a flood-wait, the deletion stays **pending**: a banner shows the pending count and the last error, and the app retries automatically (even after a restart) until it succeeds. Meanwhile the file stays hidden from the drive.
- **There is no trash**: if you need a copy, copy it elsewhere first. Folders are deleted with their content, as when you delete a folder in Windows.
- **Privacy:** the deletion reaches your other PCs through **anonymous tombstones** (no name, size or hash), cleaned up automatically after 7 days.
- **Honest limits:** Telegram performs the actual deletion asynchronously and can slow it down with flood-waits, so the "pending" state for a while is normal; on very large deletions the local SSD is used for cache/staging and the retries may keep writing for a while. The secure overwrite of local staging files is **best-effort** on SSD/NTFS (not guaranteed at 100%: encryption is the real protection for archived files), and the retention of deleted data on Telegram's servers is decided by Telegram and cannot be verified by the app. Deleting a file does not delete the channel.

### 7.5 Details and integrity

On the **Drive** page, selecting a file shows path, size, dates, number of parts, SHA-256 and whether the file is encrypted. The SHA-256 lets you compare the file integrity against a local copy.

## 8. Transfers

The **Transfers** page shows uploads and downloads with filters (**All**, **Active**, **Queued**, **Completed**, **Errors**).

For each transfer you can:

- **pause** and **resume**;
- **cancel** (with confirmation);
- **retry** if it failed;
- **delete** (1.1.0) with the **Delete** action in the **Actions** column: for a **completed** transfer it deletes the file from Telegram and removes the entry from the history; for an **in-progress or queued** transfer the action becomes **Cancel and delete**, which stops the transfer, deletes the already-uploaded parts and removes the entry from the history. The confirmation shows name and size and warns that the operation is permanent;
- see size, progress, speed, ETA, parts sent and error code.

**Clear completed** removes finished transfers from the list. The transfer history and the local log can be removed entirely from **Settings → Security → Clear log and history** (section 11.4). Concurrency and the speed limit are configured in Settings → Performance.

![Transfers page](screenshots/en-transfers.png)

## 9. Sync

The **Sync** page is used to **index your Telegram content read-only**:

1. enable sync in Settings → Synchronisation, or select channels on the page (the selection enables sync);
2. choose the channels to consider (including Saved Messages);
3. click **Rescan**.

The app reads only media metadata (photos, videos, documents, audio) and shows statistics by type. It **does not** modify, delete or re-upload anything on Telegram: originals stay where they are. Do not delete the source channels or you will lose that data.

Sync is a consultation tool: to store files in the drive, use the mounted drive letter.

**Check for changes now (since 1.0.2).** The Sync page also has a **Check for changes now** button: it aligns the index with other PCs immediately. It downloads the newest remote generation, merges it with local changes, pushes pending local changes and reports the generation. It is different from **Rescan** (which re-reads Telegram media read-only): use it when another PC added or changed files and you do not want to wait for the ~1 minute poll. When offline it shows a warning without crashing and does not modify anything. It was verified live on a real session (toast and generation reported).

![Sync page](screenshots/en-sync.png)

## 10. Encryption

### 10.1 What it is for

Encryption protects the **content** of files: they are encrypted on your PC with AES-256-GCM before being sent to Telegram. Without the passphrase (or the recovery key), the content is unreadable even for someone who obtains the messages.

### 10.2 Benefits

- Telegram cannot read the file content.
- Anyone with access to the channel sees only opaque messages.
- The key is never stored on disk together with the files.
- **Faster encrypted transfers (1.0.2):** the MIT AES/IGE/CTR implementation used by the Telegram transport was optimized (~40× on IGE); file format, keys and security are unchanged. Technical details: [aes-ige.md](aes-ige.md).

### 10.3 Risks (read carefully)

- **If you lose the passphrase and the recovery key, the files are unrecoverable.** There is no reset, no recovery and no backdoor.
- Encrypted files **cannot be opened in the Telegram app**: you see only unreadable messages. You need Siderale Drive and the passphrase.
- Encryption applies to files uploaded **while it is enabled**. Existing unencrypted files stay unencrypted.
- Disabling encryption is refused while encrypted files still exist, to avoid locking you out of them.

### 10.4 Enabling encryption

1. Go to **Settings → Security** (or choose the option during onboarding).
2. Click **Enable encryption**.
3. Choose a passphrase of at least 8 characters and repeat it; the strength indicator shows how good it is.
4. Confirm. The app shows the key fingerprint.
5. **Export the recovery key immediately** (section 10.5): choose the destination yourself, preferably a USB stick kept offline, far from the PC. It is the only way to recover files if you forget the passphrase.

### 10.5 Recovery key

**Settings → Security → Export recovery key** opens the Windows Save dialog and writes the `SideraleDrive-RecoveryKey.json` file **where you choose**, for example on a USB stick. In 1.1.0 the export works from the **unlocked** app **without re-entering the passphrase** (the key is in memory); if the vault is locked, the app asks for the passphrase first (including at startup). The file contains the key material in clear text: the app warns you to keep it **offline**, treat it like a password, do not email it and do not leave it on the PC you want to protect. If an old recovery-key file remains in the data folder, the app reports it and offers to remove it.

If you change PC, the same vault is needed to read encrypted files: regain access with the passphrase or import the recovery key on the new PC.

### 10.6 Disabling (when possible)

If there are no encrypted files, you can disable encryption in **Settings → Security → Disable encryption** by entering the passphrase. If encrypted files exist, the operation is refused: they would become unreadable.

![Settings page](screenshots/en-settings.png)

## 11. Settings

### 11.1 General

- **Language**: Automatic / Italiano / English.
- **Start with Windows**: launch the app when signing in to Windows.
- **Minimise to the notification area**: closing the window keeps the app running in the tray.
- **Reduce motion**: a more static interface.
- **Device name**: the name the app uses for its Telegram session (it appears among the linked devices/sessions). Use a recognisable name; changing it restarts the Telegram client while keeping the saved session.

### 11.2 Drive & cache

- **Drive letter**: from `E:` to `Z:` (default `S:`). If the drive is mounted, the new letter applies from the next mount.
- **Mount at startup**: automatic mount after sign-in.
- **Storage channel name**: title of the dedicated Telegram channel (default `Siderale Drive`); created if missing.
- **Channels as top-level folders**: creates/uses a dedicated channel for each top-level folder.
- **Storage capacity**: always shows **Unlimited**. Telegram does not declare a total quota, so the app does not invent one; responsible-use rules still apply.
- **Maximum cache size**: local space for recently read files (default 8 GiB; larger values reduce repeated downloads).
- **Maximum staging size**: local space for uploads waiting to complete (default 24 GiB).

### 11.3 Performance

- **Concurrent uploads**: from 1 to 2 files uploaded in parallel (chunks of the same file stay sequential).
- **Concurrent downloads**: from 1 to 4 chunk downloads in parallel.
- **Speed limit**: 0 = unlimited, or a value in KiB/s applied to **uploads**.
- **Used-space reminder**: not a limit; you are warned when used space exceeds this threshold (default 50 GB).

All these settings take effect immediately, without restarting the app. Higher values can saturate the connection or consume more bandwidth; for moderate personal use the defaults are prudent.

### 11.4 Security

- Encryption status, enable/disable, key fingerprint.
- **Export recovery key**: opens the Save dialog and writes the file where you choose, with an offline-storage warning (see section 10.5).
- **Clear log and history** (1.1.0): with confirmation it deletes the local log **and the finished transfer history**; active transfers and pending deletions are kept. The log is anonymous (no file names or paths); export it first if you need it for a report.

### 11.5 Synchronisation

Enable/disable indexing and manage the selected channels (see section 9).

### 11.6 Advanced

- **Telegram API credentials**: shows the source (bundled in the build / personal / none) and lets you enter or remove your own `api_id` and `api_hash`. Personal credentials take precedence.
- **Data folders**: open the data folder or the log folder.
- **Reset settings**: restore defaults (files and transfers are not touched).
- **Device**: version and technical paths.
- **Danger zone**:
  - **Sign out of account** (confirmation required): unmounts `S:`, detaches the store, attempts server-side logout, clears the local session and returns to sign-in/QR. **API credentials, index and settings are kept**; signing in again needs a new QR. Use it to remove a session (for example on a second PC).
  - **Quit Siderale Drive** (confirmation required): closes the app; if the drive is mounted it is unmounted and running transfers are paused.

### 11.7 Log and About

The **Log** page shows app activity with search, level filters and export. Sensitive information (phone numbers, hashes, tokens, passphrases) is redacted automatically; failed commands are logged too. From the **About** page you can open the manuals, the license, the third-party notices, the security policy and the data folders: the documents are bundled in `resources/docs` with the installed app.

![Log page](screenshots/en-logs.png)

![About page](screenshots/en-about.png)

## 12. Multiple PCs

You can use the same Telegram account on several computers:

1. install Siderale Drive on the second PC and sign in with the same account;
2. wait for the index to be read from the channel (about one minute);
3. changes made on one PC appear on the others with the same delay (index polling every minute);
4. if you do not want to wait, use **Sync → Check for changes now** on the receiving PC: it pulls and merges the newest remote generation and pushes pending local changes immediately;
5. **deletions** propagate through anonymous tombstones: a file deleted on one PC disappears on the others after synchronisation and is deleted from Telegram.

A step-by-step procedure to test the 1.1.0 portable build on a second PC (Surface) is in [PROVA_DUE_PC.md](PROVA_DUE_PC.md).

Important rules:

- **same account** on all PCs;
- for encrypted files, **same vault**: the same passphrase or an imported recovery key;
- if two PCs create files with the **same name** in the same folder at the same time, both copies are kept: one is renamed with a `(conflitto YYYY-MM-DD)` suffix. Nothing is ever deleted automatically;
- avoid editing the same file from two PCs at the same time: the drive is designed for one writer at a time.

**Honest note:** the real two-PC test **was not executed** (no consent at test time): the procedure is ready but is not a test report.

## 13. Space and warnings

- The Drive page shows the **used space**, file/folder counts, the **Unlimited** label and a **responsible-use reminder**. There is no capacity bar or percentage: Telegram does not declare a total quota, so the app does not invent one.
- The **50 GB threshold** (configurable in Settings → Performance) is a **responsible-use reminder**, not a limit. It reminds you that you are using the account intensively.
- **Unlimited capacity in the UI does not mean unlimited tolerance from Telegram**: the account can still be rate-limited or restricted if used unusually. Keep usage personal and moderate.
- Telegram limits the size of **each single message**: 2 GB on free accounts, 4 GB on Premium. The app automatically splits larger files into 16 MiB parts.
- Local disk space is also needed for cache and staging: keep it in mind when working with very large files.

## 14. Local data and privacy

### 14.1 Where the data is

Installed version: `%APPDATA%\Siderale Drive` (usually `C:\Users\<name>\AppData\Roaming\Siderale Drive`). It contains:

| File/folder | Content |
| --- | --- |
| `settings.json` | settings |
| `session.bin` | Telegram session, encrypted with DPAPI; **never plaintext** (not saved at all if DPAPI is unavailable) |
| `credentials.bin` | optional personal API credentials, encrypted with DPAPI |
| `vault.json` | encryption vault descriptor (salt, check, fingerprint; **not** the key) |
| `index\index.json` | folder/file index |
| `cache\` | read cache |
| `staging\` | files waiting to be uploaded |
| `transfers.json` | transfer queue |
| `sync-state.json`, `onboarding.json` | sync and onboarding state |
| `logs\` | daily logs with sensitive data redacted |
| `mount\` | temporary rclone config, log and VFS cache |
| `SideraleDrive-RecoveryKey.json` (or the path you choose) | **only if exported**: recovery key in clear text. Since 1.1.0 you can save it outside the PC (e.g. USB); if a copy remains in the data folder, the app reports it and offers to remove it |

Portable version: the same files in `SideraleDriveData` next to the executable. Nothing is written to the repository or program folder.

### 14.2 Privacy

- No telemetry, no statistics, no project servers.
- The only connections are to the Telegram API; the mount uses a local address (`127.0.0.1`) that never leaves the PC.
- External links open only when you click them and only for the allowlisted Telegram documentation hosts (`my.telegram.org`, `core.telegram.org`, `telegram.org`); other URLs are blocked and logged redacted.
- The session is DPAPI-only and the production build has **no plaintext fallback**: it is never written in plaintext. A legacy plaintext session file is deleted and ignored.
- The full phone number is never shown in the interface or in logs: only a masked version.
- **Anonymous log (1.1.0):** logs no longer contain file names or paths (only operation, error code, status and duration); legacy log files are wiped on the first 1.1.0 start. Logs stay local and can be exported or cleared.
- **Anonymous tombstones (1.1.0):** index deletion markers contain no file name, size or hash and are cleaned up after 7 days.
- **Cache, staging and history:** deleting a file also cleans the read cache, staging and transfer history; log and history can be removed entirely from Settings → Security → **Clear log and history**.
- The test folder is not included in the installer/portable build: test code is not part of the distributed app.

For technical details see [SECURITY.md](../SECURITY.md).

## 15. Common problems and error codes

Every failed command is **logged in the Log page** and shown with a translated message and a **practical hint**. This table lists the most common codes and what to do.

| Code | Meaning | What to do |
| --- | --- | --- |
| `E_NO_API_KEY` | missing `api_id`/`api_hash` | on the sign-in screen click **Enter API credentials** (or Settings → Advanced after signing in) |
| `E_NETWORK` | network or Telegram unreachable | check connection, firewall, VPN/proxy; the app retries by itself |
| `E_TIMEOUT` | the request took too long | retry; if it keeps happening, check your connection |
| `E_FLOOD_WAIT` | too many attempts or requests | wait the requested time (even many minutes) and retry calmly |
| `E_NOT_AUTHENTICATED` | no active Telegram session | sign in with your account and try again |
| `E_SESSION_EXPIRED` | session revoked or expired | sign in again |
| `E_PHONE_INVALID`, `E_CODE_INVALID`, `E_CODE_EXPIRED`, `E_PASSWORD_INVALID` | wrong or expired sign-in data | check again; request a new code when expired |
| `E_DRIVER_MISSING` | WinFsp not installed | open Drive and click **Install component** (3.4) |
| `E_VAULT_LOCKED` | encryption enabled but vault locked | unlock encryption with the passphrase (Settings → Security) before mounting or transferring |
| `E_PASSPHRASE_WRONG` | wrong passphrase | retry; if forgotten, use the recovery key |
| `E_LETTER_IN_USE` / `E_INVALID_LETTER` | drive letter already used or invalid | choose another letter (`E:` to `Z:`) in Settings → Drive & cache |
| `E_RCLONE_NOT_FOUND` / `E_RCLONE_START_FAILED` | the rclone component is missing or cannot start | reinstall the app; close other app instances, check your antivirus and retry |
| `E_MOUNT_LOST` | the drive was unmounted unexpectedly | unmount and mount again from the Drive page |
| `E_NOT_READY` | the service is not ready yet | wait a few seconds and retry |
| `E_CHANNEL_NOT_FOUND` | Telegram channel not found | select the channels again from the Sync page |
| `E_STAGING_MISSING` | the pending file is no longer on disk | the transfer is marked failed: copy the file again |
| `E_DISK_FULL` | not enough local space | free space (cache/staging) or reduce sizes in Settings |
| `E_DRIVE_UNMOUNTED` | the drive is not mounted | mount the drive from the Drive page |
| `E_ENCRYPTED_FILES_EXIST` | tried to disable encryption while encrypted files exist | not possible: those files stay encrypted |
| `E_PERMISSION` / `E_INVALID_ARGUMENT` | permission denied or invalid data | check the fields or Windows permissions and retry |
| `E_UNKNOWN` | unclassified error | retry; if it persists export the Log and attach it to a report |

General suggestions:

1. retry after a few seconds;
2. unmount and mount the drive again;
3. close and reopen the app;
4. check the **Log** and export it if needed;
5. make sure antivirus/firewall do not block `rclone.exe` or the app's connections.

**Testing note (1.1.0):** final automated tests **162/162 unit/integration** (including 18 tests on deletion/privacy, session/vault, recovery and UI wiring) and **105/105 mount/WebDAV**; e2e on a `--local-test` instance for deletion/privacy **22/22** (`artifacts/e2e-110.json`). **Real deletion: tested by the owner** on a real Telegram account: **3 MB uploaded** (3 × 1 MB files) and **all three deleted** (one from the Drive page, one from the Transfers page, one from File Explorer); channel from 1 to 4 messages after upload and to 2 after deletion, final index `active=0`, **19 anonymous tombstones**, staging clean, history and log without names; session active, `S:` mounted and empty; no logout/login. Total uploaded for the release: 3 MB (within the 50 MB limit). **Encryption/vault: verified only in an isolated `--local-test` instance** with mock storage (5/5), not on the real account. **Real two-PC test: not executed** (no consent; [PROVA_DUE_PC.md](PROVA_DUE_PC.md) is a guide). **Official Telegram Test DC: blocked** at the test-sign-in step: `auth.sendCode` succeeds, sign-in with the reserved test numbers returns `PHONE_CODE_INVALID`; the only official source consulted is <https://core.telegram.org/api/auth#test-accounts> (numbers `99966XYYYY`, code `XXXXX`, X in 1..3). If you hit a problem, keep the Log: it is the most useful tool to understand what happened.

## 16. Uninstall

### 16.1 Installed version

1. Open **Settings → Apps → Installed apps** (or **Control Panel → Programs and Features**).
2. Select **Siderale Drive** and choose **Uninstall**.
3. The installer asks: **“Do you want to keep Siderale Drive local data (index, cache, logs and pending uploads)?”**
   - **Yes**: the app is removed, data stays in `%APPDATA%\Siderale Drive` for a future reinstall.
   - **No**: local data in `%APPDATA%\Siderale Drive` is deleted too.
4. Uninstalling **does not** delete the files stored on Telegram: they stay in the channel until you delete them (from Siderale Drive or from Telegram).

### 16.2 Portable version

Delete the executable and the `SideraleDriveData` folder. If you want to keep the data, move the folder first.

### 16.3 Before uninstalling

- Unmount the drive and make sure no transfers are running.
- If you used encryption, make sure you have the passphrase or the recovery key: without them, encrypted files on Telegram stay unreadable even after reinstalling.
- If you want to remove data from Telegram too, delete files from the drive (or delete the channels from the Telegram app) **before** uninstalling.

## 17. Responsible use

> **Siderale Drive is a personal, experimental project. Use it moderately and at your own risk.**
>
> - It is **not a backup service**. Keep copies of important files elsewhere.
> - Telegram may rate-limit or suspend accounts that use the API intensively or unusually.
> - Unlimited capacity in the UI does not mean unlimited tolerance from Telegram: keep usage personal and moderate.
> - Without encryption, files are technically accessible to Telegram.
> - With encryption, losing the passphrase and recovery key means losing the files.
> - The software is provided without warranty of any kind.
> - It is not affiliated with Telegram: it uses the official API and is an independent project.
>
> Full text: [USO_RESPONSABILE.md](USO_RESPONSABILE.md).

## 18. FAQ

**Do I have to pay anything?**
No. The program is free and open source (MIT code); you use your own account and Telegram space.

**Why don't I see “2 TB” or “Premium limit” anymore?**
Because Telegram does not declare a total storage quota: showing a ceiling or a percentage was invented. The UI now shows **used space** and **Unlimited**; the 50 GB threshold is only a configurable responsible-use reminder. Unlimited capacity does not mean Telegram tolerates unlimited use: the account can still be restricted.

**Do the speed and concurrency settings work?**
Yes, since 1.0.1: concurrent uploads (1–2), concurrent downloads (1–4) and the upload speed limit (KB/s, 0 = unlimited) apply immediately; the device name is used for the Telegram session.

**Why doesn't a copied file appear immediately on the Drive page?**
The page updates itself from app events, but the file exists on Telegram only after rclone's write-back/upload: in the final 1.0.2 measurements the row appeared after 5.4 s and a deletion disappeared after 0.33 s. You can always use **Refresh** or wait.

**What does “Check for changes now” do?**
It aligns the index with other PCs immediately: it downloads the newest remote generation, merges local changes, pushes pending local changes and reports the generation. It is different from “Rescan” (which re-reads Telegram media) and works offline with a warning.

**Why are thumbnails/streaming fast?**
Since 1.0.2 Telegram range requests follow the API rules (4096-byte offsets, power-of-two limits, no 1 MiB boundary crossing) and unencrypted files are read only for the needed bytes instead of whole 16 MiB parts. Measured cold values: JPG 74 ms, PNG 6 ms, MP4 8 ms; VLC on a 5.5-minute 720p video: start/seek 0 s ≈5.9 s, seek 150 s ≈7.4 s, seek 320 s ≈6.3 s. Windows may cache thumbnails and the test PC had no default player (only VLC/ffmpeg), so numbers can vary.

**Are encrypted transfers faster?**
Yes: the AES/IGE shim is ~40× faster on IGE, but file format, keys and security are unchanged.

**Does the Telegram Test DC work for testing?**
Not at the moment, it is blocked by Telegram: the test servers accept the connection and `auth.sendCode`, but sign-in with the reserved test numbers returns `PHONE_CODE_INVALID`. The only official source consulted is <https://core.telegram.org/api/auth#test-accounts>; unblocking requires a pre-registered test account or test credentials from the my.telegram.org test panel. The harness is ready.

**Are my files safe?**
It depends on what you mean. The session is encrypted with DPAPI and never saved in plaintext (the production build has no plaintext fallback); logs are anonymous and redacted; external links are allowlisted to Telegram documentation hosts; file encryption is optional. Read [SECURITY.md](../SECURITY.md) for the full threat model. It is not a backup: keep copies elsewhere.

**Can Telegram read my files?**
Without encryption, yes: they are ordinary documents. With encryption, content is encrypted on your PC and unreadable without your key.

**Can I use the app if the build has no API key?**
Yes: on the sign-in screen click **Enter API credentials**, enter the `api_id` and `api_hash` created at my.telegram.org, save, then regenerate the QR code. No rebuild is required.

**I forgot the passphrase: can I recover the files?**
Only with the exported recovery key. Without both, encrypted files are lost. There is no server-side recovery.

**Where should I store the recovery key?**
Choose the destination in the Save dialog: a USB stick or a medium kept offline, outside the PC, is recommended. In 1.1.0 the app warns that the file must be stored offline and reports any legacy copy left in the data folder.

**What if I lose the PC or it breaks?**
If you have the passphrase or the recovery key, reinstall Siderale Drive on another PC, sign in with the same account and read the files from the channel. Without them, encrypted files stay unreadable.

**Can I use it on multiple PCs?**
Yes, with the same account. For encrypted files you need the same vault/recovery key. Avoid editing the same file simultaneously. The real two-PC test **was not executed** (no consent): the procedure is in [PROVA_DUE_PC.md](PROVA_DUE_PC.md).

**How do I upgrade from 1.0.0, 1.0.1 or 1.0.2?**
Close the app, run the 1.1.0 installer over the existing version (or replace the portable executable) and reopen it: the data in `%APPDATA%\Siderale Drive` (or `SideraleDriveData`) is preserved; old log files are removed at first start (the new log format is anonymous). See [INSTALL_GUIDE.md](INSTALL_GUIDE.md).

**How do I really quit the app?**
Use **Quit** in the tray menu, or Settings → Danger zone → **Quit Siderale Drive**. Closing the window with the X usually minimises the app to the tray (you can change this in Settings → General).

**How do I sign out of the account or remove the session from another PC?**
Go to **Settings → Account → Sign out of Telegram account (or the account menu at the bottom left)** and confirm. The app unmounts `S:`, detaches the store, attempts server-side logout, clears the local session and returns to the sign-in/QR screen; API credentials, index and settings are kept. Signing in again needs a new QR. **Quit Siderale Drive** only closes the app and does not revoke the session.

**Does it work without WinFsp?**
The app works, but without WinFsp there is no drive letter. You can still use the file list, transfers and sync.

**Why does SmartScreen warn me?**
Because the executables are unsigned. Verify the hash and choose “More info → Run anyway” only if the file comes from the official release.

**Why is the drive not in File Explorer?**
Check: WinFsp installed, drive mounted, letter free, app connected to Telegram. See the error-code table in section 15.

**Can I use letters other than S:?**
Yes, from `E:` to `Z:`, in Settings → Drive & cache.

**What happens if I delete a file from the drive?**
Since 1.1.0 deletion is a complete action: from the row, the menu, the details panel, multi-selection or File Explorer (`Delete`), with a confirmation that shows name/count/size and warns that it is permanent. The file leaves the index immediately and its Telegram messages are deleted; the read cache, staging and transfer history are cleaned too. There is no trash: the operation is permanent.

**Why does a deletion stay “pending”?**
It happens when Telegram is unreachable or answers with a flood-wait: the file disappears from the drive immediately, the app shows the pending count and the last error and retries automatically, even after a restart, until it succeeds. You do not need to do anything; if it persists, check the connection and the Log.

**Can I use Siderale Drive on Mac or Linux?**
No, it is Windows 10/11 x64 only (WinFsp is a Windows component).

**How do I uninstall and delete everything?**
See section 16. Files on Telegram stay until you delete them.

**I found a bug: how do I report it?**
Keep the Log (Log page → Export), note the steps and the error code, and follow the instructions in [SECURITY.md](../SECURITY.md) for security issues or contact the project for anything else.

## 19. Glossary

| Term | Meaning |
| --- | --- |
| **MTProto** | Protocol used by the Telegram client to talk to the servers. |
| **api_id / api_hash** | Credentials identifying the application to the Telegram API. |
| **DPAPI** | Windows Data Protection API: encrypts files with the user's key. |
| **WinFsp** | Open-source Windows driver that makes virtual drives possible. |
| **rclone** | Open-source program that mounts remote storage (here the local WebDAV server). |
| **WebDAV** | File-sharing protocol used internally between Siderale Drive and rclone. |
| **Chunk** | A part of a file: here a 16 MiB Telegram message. |
| **Staging** | Local folder where a file waits until it has been uploaded. |
| **Cache** | Local copy of recently read files, for faster reopening. |
| **Index** | List of folders, files, sizes, dates and SHA-256. |
| **Generation** | Numbered index version stored in the channel for synchronisation. |
| **Vault** | Structure holding the passphrase verifier and the encryption key. |
| **Recovery key** | Exportable file that lets you read encrypted files without the passphrase. |
| **Unlimited** | UI label for space: Telegram does not declare a total quota. It is not a guarantee of account capacity. |
| **Space reminder** | Threshold (default 50 GB) above which the app warns you: a responsible-use reminder, not a limit. |

---

**Related documents:** [INSTALL_GUIDE.md](INSTALL_GUIDE.md) · [FAQ.md](FAQ.md) · [USO_RESPONSABILE.md](USO_RESPONSABILE.md) · [COME_E_STATO_COSTRUITO.md](COME_E_STATO_COSTRUITO.md) · [SECURITY.md](../SECURITY.md) · [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md) · [README](../README.md)
