# Install, upgrade, uninstall and portable guide — Guida a installazione, aggiornamento, disinstallazione e portable

**Siderale Drive 1.1.0** · Windows 10/11 (x64)
English first, Italian below. / Prima l'inglese, poi l'italiano.

> **WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos** — <https://github.com/winfsp/winfsp>
> Distributed as the unmodified official installer under the WinFsp FLOSS exception. See [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

---

## English

### 1. Before you start

You need:

- Windows 10 or Windows 11, 64-bit;
- about 250 MB of free disk space for the application, plus space for cache and upload staging (see Settings);
- an internet connection;
- a Telegram account;
- one UAC confirmation to install WinFsp (optional, but required for the drive letter).

The application itself does not need administrator rights. The installer is per-user. The binaries are **not code-signed**.

### 2. Download and verify

1. Download the files you need from the release page:
   - `Siderale-Drive-Setup-1.1.0.exe` (NSIS installer, per-user);
   - `Siderale-Drive-Portable-1.1.0.exe` (portable single executable).
2. Verify the SHA-256 hash. The release ships a `SHA256SUMS.txt` with the SHA-256 of each binary; the values are also listed in the 1.1.0 release report. In PowerShell (replace the path):

   ```powershell
   Get-FileHash .\Siderale-Drive-Setup-1.1.0.exe -Algorithm SHA256
   ```

3. Compare the output with `SHA256SUMS.txt`. If it does not match, do not run the file.

The 1.1.0 build was produced on 2026-12-03; the final test status (162/162 unit/integration, 105/105 mount/WebDAV, 22/22 e2e deletion/privacy, 5/5 encryption local-test) and the real-account test evidence are in [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md).

### 3. Installer (recommended)

1. Double-click `Siderale-Drive-Setup-1.1.0.exe`.
2. **SmartScreen**: if Windows shows “Windows protected your PC”, click **More info → Run anyway**. This is expected for an unsigned build. Only do this if the file comes from the official release and the hash matches.
3. Follow the installer: the installation is per-user and does not require administrator rights for the application. You can change the install directory.
4. The installer creates a Start menu shortcut and, by default, a desktop shortcut.
5. Launch Siderale Drive.

### 4. Upgrade from 1.0.0 / 1.0.1 / 1.0.2

1. Close Siderale Drive (tray menu → Quit) and make sure no transfers are running.
2. Run `Siderale-Drive-Setup-1.1.0.exe` over the existing installation (or replace the portable executable as described in section 5).
3. The upgrade **keeps** your local data in `%APPDATA%\Siderale Drive`: settings, index, cache, logs, vault descriptor, pending uploads and the DPAPI-encrypted session/credentials. Export a recovery key copy first if encryption is enabled, as a precaution.
4. 1.1.0 keeps your data in place and removes the old log files (the new log format is anonymous); a legacy plaintext session file, if present, is removed. The DPAPI-only session policy remains (if DPAPI is unavailable you will be asked to sign in again).
5. If the drive is mounted, unmount it before upgrading and mount it again afterwards.

There is no automatic update: check the release page for new versions.

### 5. Portable

The portable executable starts without installing. It stores its data in a folder named `SideraleDriveData` created **next to the executable**.

- To upgrade: close the app, replace the older portable executable (1.0.0–1.0.2) with `Siderale-Drive-Portable-1.1.0.exe`; the `SideraleDriveData` folder is kept.
- To move the app: copy the executable and the `SideraleDriveData` folder together.
- To remove the app: delete the executable and the folder.
- The portable build is not registered in “Apps & features” and does not create shortcuts automatically.
- The portable executable has `requestExecutionLevel: user` and does not require administrator rights. The WinFsp MSI still needs the one-time UAC confirmation if you install the driver.

### 6. WinFsp installation (drive letter)

Siderale Drive ships the official WinFsp 2.2.26323 MSI. The driver is installed only from the app, only after explicit consent:

1. Open the **Drive** page.
2. If WinFsp is missing, click **Install component**.
3. Confirm the consent message, then the Windows UAC prompt.
4. Wait for the MSI installation to finish (`msiexec /qn /norestart`, run by Windows itself with `RunAs`).
5. If the app reports `already_installed`, the driver was already present.

Details:

- The app never installs the driver silently and never runs generated scripts.
- If you decline UAC, the app reports a declined installation and continues to work without the drive letter. You can retry later.
- If the driver is not detected after installation, reboot Windows once and retry detection from the Drive page.
- WinFsp is not linked into the app; it is used by the bundled rclone process when mounting. The About screen links to the third-party notices that contain the required WinFsp notice.

### 7. First run

1. Choose the language (Automatic / Italiano / English).
2. Sign in with a QR code (recommended) or with phone number + code + optional two-step password.
3. If the build has no bundled Telegram API key, the login screen shows “Telegram API not configured” and an **Enter API credentials** button. Enter your own `api_id` / `api_hash` (created at <https://my.telegram.org/apps>) directly there, save, then regenerate the QR code. Credentials are stored encrypted with DPAPI in `credentials.bin`. You can also edit them later in Settings → Advanced.
4. The first-run onboarding lets you enable encryption (optional) and export the recovery key to the path you choose (for example a USB stick); the app warns you to keep it offline.
5. Mount the drive from the Drive page. The `Siderale Drive` Telegram channel is created automatically.
6. If encryption is enabled and the vault is locked, the app asks for the passphrase at startup (you can postpone it with **Later**); encrypted files stay inaccessible until the vault is unlocked.

### 8. Where local data lives

Installed version:

```
%APPDATA%\Siderale Drive\
  settings.json
  session.bin            (Telegram session, DPAPI-encrypted; never plaintext)
  credentials.bin        (optional personal API credentials, DPAPI-encrypted)
  vault.json             (encryption vault descriptor, no key)
  index\index.json
  cache\
  staging\
  transfers.json
  sync-state.json
  onboarding.json
  logs\
  mount\                 (temporary rclone config/log/VFS cache)
  SideraleDrive-RecoveryKey.json   (only if exported; 1.1.0 lets you save it elsewhere, e.g. USB)
```

Portable version: the same layout inside `SideraleDriveData\` next to the executable.
Nothing is stored in the repository or in the program installation folder.

### 9. Uninstall

#### Installed version

1. Settings → Apps → Installed apps → **Siderale Drive** → **Uninstall** (or Control Panel → Programs and Features).
2. NSIS asks: “Do you want to keep Siderale Drive local data (index, cache, logs and pending uploads)?”
   - **Yes** (default): the app is removed; `%APPDATA%\Siderale Drive` stays for a future reinstall.
   - **No**: `%APPDATA%\Siderale Drive` is removed as well.
3. Files stored on Telegram are **not** deleted by uninstalling. They remain in the channel until you delete them.
4. If you used a custom data directory (for diagnostics or development), it is not touched by the uninstaller: remove it manually if needed.

#### Portable version

Delete the executable and the `SideraleDriveData` folder next to it.

### 10. Before uninstalling

- Unmount the drive and wait for transfers to finish or cancel them.
- If encryption is enabled, make sure you have the passphrase or the recovery key exported. Without them, encrypted files on Telegram cannot be read after a reinstall.
- If you want to delete the data from Telegram too, delete the files from the mounted drive or delete the channels in the Telegram app **before** uninstalling.
- Keep the `logs\` folder if you are reporting a problem.

### 11. Hashes

Hash values are **not embedded in this guide**; they are published with each release:

- `SHA256SUMS.txt` — SHA-256 of the release installers and portable executable;
- the 1.1.0 release report — [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md) — full verification report, commands and evidence;
- the vendored third-party binaries (rclone, WinFsp) are restored and verified by `scripts/fetch-vendor.mjs` from pinned SHA-256 values (the same values are recorded in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)).

How to compute and check a hash on Windows:

```powershell
Get-FileHash .\release\Siderale-Drive-Setup-1.1.0.exe -Algorithm SHA256 | Format-List
```

If a published hash and your file do not match, delete the file and download it again.

### 12. Troubleshooting installation

| Symptom | What to do |
| --- | --- |
| SmartScreen blocks the installer | Verify the hash against `SHA256SUMS.txt`; **More info → Run anyway** only for the official file |
| Installer cannot write the destination | The installer is per-user: pick a user-writable folder or run it as your user |
| WinFsp UAC prompt is declined | The app keeps working without a drive letter; retry from the Drive page |
| `E_DRIVER_MISSING` after installation | Reboot Windows once, then use the Drive page to re-detect the driver |
| Drive letter does not appear | Check WinFsp installed, app connected, letter free, antivirus not blocking `rclone.exe`; see the Log page |
| Missing API credentials | Use **Enter API credentials** on the sign-in screen (or Settings → Advanced) with your `api_id`/`api_hash` |
| Antivirus flags `rclone.exe` | rclone.exe is the official unsigned rclone build; allow it only if the hash matches the value in THIRD-PARTY-NOTICES |
| Update installed but old version starts | Close all app instances (including the tray icon) and start the app again; the version is shown in Settings → Advanced and About |

---

## Italiano

### 1. Prima di iniziare

Ti servono:

- Windows 10 o Windows 11, 64 bit;
- circa 250 MB di spazio libero per l'applicazione, più lo spazio per cache e staging dei caricamenti (vedi Impostazioni);
- una connessione internet;
- un account Telegram;
- una conferma UAC per installare WinFsp (facoltativa, ma necessaria per la lettera di unità).

L'applicazione non richiede diritti di amministratore. L'installer è per utente. I binari **non sono firmati digitalmente**.

### 2. Download e verifica

1. Scarica dalla pagina della release i file che ti servono:
   - `Siderale-Drive-Setup-1.1.0.exe` (installer NSIS, per utente);
   - `Siderale-Drive-Portable-1.1.0.exe` (eseguibile portable).
2. Verifica l'hash SHA-256. La release include `SHA256SUMS.txt` con lo SHA-256 di ogni binario; i valori sono anche nel report della release 1.1.0. In PowerShell (sostituisci il percorso):

   ```powershell
   Get-FileHash .\Siderale-Drive-Setup-1.1.0.exe -Algorithm SHA256
   ```

3. Confronta il risultato con `SHA256SUMS.txt`. Se non coincide, non eseguire il file.

La build 1.1.0 è stata prodotta il 2026-12-03; lo stato finale dei test (162/162 unit/integration, 105/105 mount/WebDAV, 22/22 e2e eliminazione/privacy, 5/5 cifratura local-test) e le prove sull'account reale sono nel [report 1.1.0](TEST_REPORT_1.1.0.md).

### 3. Installer (consigliato)

1. Fai doppio clic su `Siderale-Drive-Setup-1.1.0.exe`.
2. **SmartScreen**: se Windows mostra «Windows ha protetto il PC», clicca **Ulteriori informazioni → Esegui comunque**. È previsto per una build non firmata. Fallo solo se il file proviene dalla release ufficiale e l'hash coincide.
3. Segui l'installer: l'installazione è per utente e non richiede diritti di amministratore per l'applicazione. Puoi cambiare la cartella di installazione.
4. L'installer crea il collegamento nel menu Start e, per impostazione predefinita, sul desktop.
5. Avvia Siderale Drive.

### 4. Aggiornamento dalla 1.0.0 / 1.0.1 / 1.0.2

1. Chiudi Siderale Drive (menu del tray → Esci) e assicurati che non ci siano trasferimenti in corso.
2. Esegui `Siderale-Drive-Setup-1.1.0.exe` sopra l'installazione esistente (oppure sostituisci l'eseguibile portable come spiegato al punto 5).
3. L'aggiornamento **conserva** i dati locali in `%APPDATA%\Siderale Drive`: impostazioni, indice, cache, log, descrittore del caveau, caricamenti in sospeso e sessione/credenziali cifrate con DPAPI. Se la cifratura è attiva, per precauzione esporta prima una copia della chiave di recupero.
4. La 1.1.0 conserva i dati e migra i vecchi log nella forma anonima; un eventuale vecchio file di sessione in chiaro viene rimosso. Resta la policy di sessione solo-DPAPI (se DPAPI non era disponibile ti verrà chiesto di accedere di nuovo).
5. Se l'unità è montata, smontala prima dell'aggiornamento e rimontala dopo.

Non esiste un aggiornamento automatico: controlla la pagina della release per le nuove versioni.

### 5. Portable

L'eseguibile portable parte senza installazione. Salva i dati in una cartella chiamata `SideraleDriveData`, creata **accanto all'eseguibile**.

- Per aggiornare: chiudi l'app, sostituisci l'eseguibile portable precedente (1.0.0–1.0.2) con `Siderale-Drive-Portable-1.1.0.exe`; la cartella `SideraleDriveData` resta.
- Per spostare l'app: copia insieme l'eseguibile e la cartella `SideraleDriveData`.
- Per rimuovere l'app: elimina l'eseguibile e la cartella.
- La versione portable non compare in «App e funzionalità» e non crea collegamenti automaticamente.
- L'eseguibile portable ha `requestExecutionLevel: user` e non richiede diritti di amministratore. L'MSI di WinFsp richiede comunque la conferma UAC una volta, se installi il driver.

### 6. Installazione di WinFsp (lettera di unità)

Siderale Drive include l'MSI ufficiale di WinFsp 2.2.26323. Il driver viene installato solo dall'app e solo dopo consenso esplicito:

1. Apri la pagina **Unità**.
2. Se WinFsp manca, clicca **Installa componente**.
3. Conferma il messaggio di consenso, poi la richiesta UAC di Windows.
4. Attendi la fine dell'installazione MSI (`msiexec /qn /norestart`, avviata da Windows stesso con `RunAs`).
5. Se l'app segnala `already_installed`, il driver era già presente.

Dettagli:

- L'app non installa mai il driver in modo silenzioso e non esegue script generati.
- Se rifiuti l'UAC, l'app segnala l'installazione annullata e continua a funzionare senza lettera di unità. Puoi riprovare in seguito.
- Se il driver non viene rilevato dopo l'installazione, riavvia Windows una volta e riprova il rilevamento dalla pagina Unità.
- WinFsp non è collegato all'app; viene usato dal processo rclone incluso durante il montaggio. La schermata Informazioni rimanda agli avvisi di terze parti che contengono l'avviso WinFsp richiesto.

### 7. Primo avvio

1. Scegli la lingua (Automatico / Italiano / English).
2. Accedi con il codice QR (consigliato) oppure con numero di telefono + codice + eventuale password di verifica in due passaggi.
3. Se la build non include una chiave API di Telegram, la schermata di accesso mostra «API di Telegram non configurata» e il pulsante **Inserisci credenziali API**. Inserisci lì il tuo `api_id` / `api_hash` (creati su <https://my.telegram.org/apps>), salva e poi rigenera il codice QR. Le credenziali sono salvate cifrate con DPAPI in `credentials.bin`. Puoi modificarle anche in seguito da Impostazioni → Avanzate.
4. L'introduzione iniziale permette di attivare la cifratura (facoltativa) ed esportare la chiave di recupero sul percorso scelto (ad esempio una chiavetta USB); l'app avvisa di conservarla offline.
5. Monta l'unità dalla pagina Unità. Il canale Telegram `Siderale Drive` viene creato automaticamente.
6. Se la cifratura è attiva e il caveau è bloccato, all'avvio l'app chiede la passphrase (puoi rimandare con **Più tardi**); i file cifrati restano inaccessibili finché il caveau non viene sbloccato.

### 8. Dove sono i dati locali

Versione installata:

```
%APPDATA%\Siderale Drive\
  settings.json
  session.bin            (sessione Telegram, cifrata DPAPI; mai in chiaro)
  credentials.bin        (eventuali credenziali API personali, cifrate DPAPI)
  vault.json             (descrittore del caveau di cifratura, senza chiave)
  index\index.json
  cache\
  staging\
  transfers.json
  sync-state.json
  onboarding.json
  logs\
  mount\                 (configurazione/log/cache VFS temporanei di rclone)
  SideraleDrive-RecoveryKey.json   (solo se esportata; dalla 1.1.0 puoi salvarla altrove, es. USB)
```

Versione portable: la stessa struttura dentro `SideraleDriveData\` accanto all'eseguibile.
Niente viene salvato nel repository o nella cartella di installazione del programma.

### 9. Disinstallazione

#### Versione installata

1. Impostazioni → App → App installate → **Siderale Drive** → **Disinstalla** (oppure Pannello di controllo → Programmi e funzionalità).
2. NSIS chiede: «Vuoi conservare i dati locali di Siderale Drive (indice, cache, registro e caricamenti in sospeso)?»
   - **Sì** (predefinito): l'app viene rimossa; `%APPDATA%\Siderale Drive` resta per una futura reinstallazione.
   - **No**: viene rimossa anche `%APPDATA%\Siderale Drive`.
3. I file archiviati su Telegram **non** vengono cancellati dalla disinstallazione: restano nel canale finché non li elimini tu.
4. Se usavi una cartella dati personalizzata (diagnostica o sviluppo), il disinstallatore non la tocca: rimuovila manualmente se serve.

#### Versione portable

Elimina l'eseguibile e la cartella `SideraleDriveData` accanto ad esso.

### 10. Prima di disinstallare

- Smonta l'unità e attendi la fine dei trasferimenti o annullali.
- Se la cifratura è attiva, assicurati di avere la passphrase o la chiave di recupero esportata. Senza, i file cifrati su Telegram non sono leggibili dopo una reinstallazione.
- Se vuoi eliminare i dati anche da Telegram, elimina i file dall'unità montata o i canali dall'app Telegram **prima** di disinstallare.
- Conserva la cartella `logs\` se stai segnalando un problema.

### 11. Hash

I valori degli hash **non sono incorporati in questa guida**; sono pubblicati con ogni release:

- `SHA256SUMS.txt` — SHA-256 degli installer e dell'eseguibile portable;
- il report della release 1.1.0 — [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md) — report completo di verifica, comandi ed evidenze;
- i binari di terze parti inclusi (rclone, WinFsp) sono ripristinati e verificati da `scripts/fetch-vendor.mjs` con SHA-256 fissati (gli stessi valori sono in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)).

Come calcolare e controllare un hash su Windows:

```powershell
Get-FileHash .\release\Siderale-Drive-Setup-1.1.0.exe -Algorithm SHA256 | Format-List
```

Se un hash pubblicato e il tuo file non coincidono, elimina il file e scaricalo di nuovo.

### 12. Risoluzione dei problemi di installazione

| Sintomo | Cosa fare |
| --- | --- |
| SmartScreen blocca l'installer | Verifica l'hash con `SHA256SUMS.txt`; **Ulteriori informazioni → Esegui comunque** solo per il file ufficiale |
| L'installer non scrive nella destinazione | L'installer è per utente: scegli una cartella scrivibile dal tuo utente o eseguilo come il tuo utente |
| La richiesta UAC di WinFsp viene rifiutata | L'app continua a funzionare senza lettera di unità; riprova dalla pagina Unità |
| `E_DRIVER_MISSING` dopo l'installazione | Riavvia Windows una volta, poi usa la pagina Unità per rilevare di nuovo il driver |
| La lettera di unità non compare | Controlla WinFsp installato, app connessa, lettera libera, antivirus che non blocchi `rclone.exe`; vedi la pagina Registro |
| Mancano le credenziali API | Usa **Inserisci credenziali API** nella schermata di accesso (o Impostazioni → Avanzate) con il tuo `api_id`/`api_hash` |
| L'antivirus segnala `rclone.exe` | rclone.exe è la build ufficiale non firmata di rclone; consentila solo se l'hash corrisponde al valore in THIRD-PARTY-NOTICES |
| Aggiornamento installato ma parte la vecchia versione | Chiudi tutte le istanze dell'app (inclusa l'icona nel tray) e riavvia; la versione è in Impostazioni → Avanzate e in Informazioni |
