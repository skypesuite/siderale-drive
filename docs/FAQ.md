# FAQ — Domande frequenti

**Siderale Drive 1.1.0** · English first, Italian below. / Prima l'inglese, poi l'italiano.

> Siderale Drive uses the Telegram API and is an independent project, not affiliated with Telegram.
> Siderale Drive usa l'API di Telegram ed è un progetto indipendente, non affiliato a Telegram.

---

## English

### What is Siderale Drive, in one sentence?

A Windows program that mounts a real drive letter (default `S:`) and stores the files inside your own private Telegram channels, with a local index and optional encryption.

### Why not just use Telegram's cloud / Saved Messages?

Telegram is a messenger, not a file system. You cannot mount Saved Messages as `S:`, you cannot browse it from Office with normal paths, and there is no versioned multi-device index or conflict handling. Siderale Drive adds the drive semantics (paths, index, chunks, caching, mount, optional encryption) on top of your Telegram account. It is not a replacement for Telegram and not a better Telegram: it is a different way to use the space you already have.

### Is it an official Telegram product?

No. It is an independent project that uses the official Telegram API. It is not affiliated with, endorsed by or associated with Telegram.

### Can Telegram read my files?

- **Without encryption:** yes. Files are stored as ordinary Telegram documents, so Telegram's servers technically hold readable content, exactly like any document you send in a chat.
- **With encryption enabled:** no. Files are encrypted on your PC with AES-256-GCM before upload; Telegram only sees opaque data. The trade-off is that you need Siderale Drive and the passphrase (or recovery key) to read them, and they cannot be previewed in the Telegram app.

### Is it safe? What is the threat model?

The session is protected with Windows DPAPI and is **never stored in plaintext** (if DPAPI is unavailable it is not persisted and you sign in again). The local WebDAV endpoint is loopback-only with a random token, logs are redacted, external links are allowlisted to Telegram documentation hosts, there is no telemetry, the renderer is sandboxed with a strict CSP, and the installer no longer ships the test folder. Encryption is optional and client-side. It does **not** protect against malware running as your Windows user, and without encryption your file content is readable by Telegram. Read the full [SECURITY.md](../SECURITY.md).

### What if I lose my passphrase?

If encryption is enabled and you lose **both** the passphrase and the recovery key, the encrypted files are unrecoverable. There is no reset, no backdoor and no recovery service. Export the recovery key and keep it offline, outside the PC.

### How do I export the recovery key?

Settings → Security → **Export recovery key** (or the onboarding step). Since 1.1.0 it opens the native Save dialog and writes the file **where you choose** — for example a USB stick — with a warning to keep it offline; if the vault is locked, the app asks for the passphrase first (including at startup). The exported `SideraleDrive-RecoveryKey.json` contains the key material in clear text: keep it offline, treat it like a password. If a legacy copy is still in the app data folder, the app reports it and offers to remove it.

### What happens when I delete a file?

Since 1.1.0 deletion is a complete action: from the Drive page (row, menu, details panel, multi-selection), from File Explorer with `Delete`, and from the Transfers page for transfer entries. A confirmation shows the name/count and size and warns that the deletion is **permanent**: the file leaves the index immediately and its Telegram messages are deleted too; the read cache, staging and transfer history are cleaned. There is no trash.

### Why does a deletion stay “pending”?

If Telegram is unreachable or answers with a flood-wait, the file disappears from the drive immediately but its Telegram cleanup stays **pending**: the app shows the pending count and the last error, retries automatically (even after a restart) until it succeeds, and keeps the file hidden meanwhile. You do not need to do anything; if it persists, check the connection and the Log.

### What are the anonymous logs and tombstones?

Since 1.1.0 the local log contains no file names or paths (only operation, error code, status and duration; legacy log files are wiped on the first 1.1.0 start), and the index deletion markers ("tombstones") keep no name, size or hash — just enough to propagate deletions to your other PCs. Both are cleaned up automatically. Settings → Security → **Clear log and history** removes the local log and the transfer history on demand.

### Where should I save the recovery key?

Choose the destination in the Save dialog: a USB stick or a medium kept offline, outside the PC, is recommended. The app warns that the file must be stored offline and reports any old copy left in the data folder.

### What if I lose the PC or it breaks?

If you have the passphrase or the recovery key, install Siderale Drive on another PC, sign in with the same Telegram account and read the files from the channel. Without the key, encrypted files remain unreadable.

### Is it a backup service?

No. It is a personal storage experiment. Telegram can restrict accounts, files can be deleted by mistake, and there is no trash. Always keep copies of important files elsewhere.

### How much can I store? What are the limits?

- Per Telegram message: **2000 MiB** on free accounts, **4000 MiB** on Premium. Siderale Drive chunks files into 16 MiB messages automatically (with a 1.9/3.9 GiB safety margin per chunk).
- Telegram does **not** declare a total storage quota for this usage: the UI shows **used space** and **Unlimited**, with no invented capacity or percentage. The **50 GB warning** is a configurable responsible-use reminder, not a limit.
- Unlimited in the UI does not mean Telegram tolerates unlimited use: keep usage personal and moderate, because accounts can be rate-limited or restricted.
- Local disk space is needed for the cache and the upload staging area, especially for very large files.

### Why don't I see “2 TB” or “Premium limit” anymore?

Because Telegram does not declare a total quota, so showing one was invented. In 1.0.1 the space UI was fixed to show only used bytes and the **Unlimited** label, and the 50 GB threshold is described as a responsible-use reminder. In 1.0.2 the space API returns **`limitBytes: null`**. Say goodbye to a fake capacity bar; the real per-message file limits are unchanged (2 GB free / 4 GB Premium).

### Do the speed and concurrency settings actually work?

Yes, since 1.0.1: **concurrent uploads** (1–2), **concurrent downloads** (1–4) and the **upload speed limit** (KB/s, 0 = unlimited) are applied live by the transfer engine, and the **device name** is used for the Telegram session (changing it restarts the client with the saved session). Values are bounded to prudent ranges in Settings.

### Why doesn't a file I copied appear immediately on the Drive page?

Since 1.0.2 the Drive page updates itself from backend events with a 300 ms debounce, but the file exists on Telegram only after rclone's write-back/upload: in the final 1.0.2 measurements the row appeared after **5.4 s** and a deletion disappeared after **0.33 s**. The manual **Refresh** button is still available. If the row never appears, use **Sync → Check for changes now** and check the Log.

### What does “Check for changes now” do?

It is the 1.0.2 on-demand index sync on the Sync page. It pulls the newest remote index generation, merges it with local data, force-pushes pending local changes and reports the new generation (`{ merged, generation, online }`). It is different from **Rescan** (which re-reads Telegram media read-only) and it is offline-safe (it warns without crashing). It was verified live on a real session (toast and generation reported).

### Why are thumbnails and video streaming faster now?

The 1.0.2 Telegram `getFile` range fixes (4096-aligned offsets, power-of-two limits, no 1 MiB boundary crossing) plus exact byte ranges for unencrypted files avoid downloading a whole 16 MiB part for a thumbnail or a seek. Measured cold: JPG **74 ms**, PNG **6 ms**, MP4 **8 ms**; VLC on a 5.5-minute 720p MP4: start/seek 0 s ≈**5.9 s**, seek 150 s ≈**7.4 s**, seek 320 s ≈**6.3 s**. Windows may cache thumbnails between runs; the test PC had no default media player (only VLC/ffmpeg). PDF has no Windows thumbnail provider on that PC (`0x8004B200`).

### Are encrypted transfers faster?

Yes: the project's MIT AES/IGE/CTR shim was optimized in 1.0.2 (~40× on IGE; e.g. 0.37 → 14.74 MB/s encrypt for 512 KiB, 16-byte AES call 41.5 → 1.04 µs). File format, keys and security are unchanged. Technical details: [aes-ige.md](aes-ige.md).

### Is the Telegram Test DC usable for testing?

Not at the moment: the test servers accept the connection and `auth.sendCode`, but sign-in with the reserved test numbers returns `PHONE_CODE_INVALID`. The only official source consulted is <https://core.telegram.org/api/auth#test-accounts> (numbers `99966XYYYY`, code `XXXXX`, X in 1..3); no broader Telegram policy is claimed. Unblocking requires a pre-registered test account or test credentials from the my.telegram.org test panel. The harness is ready.

### Can I use it on multiple PCs?

Yes, with the same Telegram account. The index is stored in the channel and polled about once a minute; deletions propagate through anonymous tombstones. For encrypted files you need the same vault (the same passphrase or an imported recovery key). If two PCs create the same file name, both copies are kept (one is renamed with `conflitto`). The guided two-PC test has **not been executed yet** (no consent at test time); [PROVA_DUE_PC.md](PROVA_DUE_PC.md) is the ready-to-run procedure, not a test report. The read-only Sync real-account test was also **not authorized** (automatic tests only).

### Does it work without WinFsp?

The app works (login, list, transfers, sync, settings), but the drive letter cannot be mounted without WinFsp. WinFsp is installed separately, only with your consent, through the official signed MSI.

### Why does Windows SmartScreen warn me?

Because the executables are not code-signed. Verify the SHA-256 hash published with the release (`SHA256SUMS.txt`) and use **More info → Run anyway** only if the file comes from the official release. Code signing is not in place for 1.1.0.

### Does it send anything to the developers?

No. There is no telemetry, no analytics, no crash reporting, no update check and no project server. The only outbound connections are to the Telegram API; the drive mount uses a WebDAV server bound to `127.0.0.1`. External links are allowlisted to Telegram documentation hosts and open only when you click them.

### Where are my files and settings stored?

Files are stored in your Telegram channels. Local settings, index, cache, staging, logs, session and vault descriptor are under `%APPDATA%\Siderale Drive` (installed version) or `SideraleDriveData` next to the executable (portable version). Nothing is stored in the repository.

### What do I need to sign in?

A Telegram account, and Telegram API credentials (`api_id` / `api_hash`). Either the build includes them (developers put them in `.env.local`, gitignored) or you enter your own **directly on the sign-in screen** with the **Enter API credentials** button (stored encrypted with DPAPI in `credentials.bin`). You can also edit them later in Settings → Advanced. The current release build may have no bundled key: the login-screen form exists exactly so that a keyless build is still usable without rebuilding.

### Can I disable encryption later?

Only if there are no encrypted files: disabling while encrypted files exist is refused, otherwise those files would become unreadable. You can leave encryption enabled and keep using the same vault.

### Can I delete the Telegram channel when I stop using the app?

You can, but you will lose the files stored there. If you want to delete data, do it from the app (or from Telegram) before uninstalling. Uninstalling the app does not delete Telegram data.

### Does it work on macOS or Linux?

No. It is Windows 10/11 x64 only, because the drive-letter component (WinFsp) is Windows-specific and the app is packaged for Windows.

### Why is the app called "experimental"?

Because 1.1.0 is a **maintenance/completion release** of a personal project, not a production product. Final automated tests (2026-12-03): **162/162 unit/integration** (including 18 tests on deletion/privacy, session/vault, recovery and UI wiring) and **105/105 mount/WebDAV**; end-to-end local-test deletion/privacy: **22/22** (`artifacts/e2e-110.json`). **Real deletion was tested by the owner** on a real Telegram account: **3 MB uploaded** (3 × 1 MB), all three files deleted (one from the Drive page, one from Transfers, one from File Explorer); channel 1 → 4 → 2 messages, final index `active=0`, anonymous tombstones, staging clean, history and log without names; session active, `S:` mounted and empty (no logout/login in the test; 3 MB total, within the 50 MB limit). **Encryption/vault were verified only in an isolated `--local-test` instance** (mock storage), not on the real account. The **real two-PC test was not executed** (guide only), the read-only Sync real-account test was **not authorized**, and the official Telegram **Test DC remains blocked** (`PHONE_CODE_INVALID` after a successful `auth.sendCode`; only source: <https://core.telegram.org/api/auth#test-accounts>). Full evidence: [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md) and `artifacts/`. It remains a personal project maintained without a support contract.

### How do I upgrade from 1.0.0, 1.0.1 or 1.0.2?

Close the app, run the 1.1.0 installer over the existing installation (or replace the portable executable) and reopen it. Local data in `%APPDATA%\Siderale Drive` (or `SideraleDriveData`) is preserved; old log files are removed at first start (the new log format is anonymous) and a legacy recovery-key file is reported. See [INSTALL_GUIDE.md](INSTALL_GUIDE.md).

### How do I really quit the app?

Use **Quit** in the tray menu, or Settings → Danger zone → **Quit Siderale Drive**. Closing the window usually minimises the app to the tray (change this in Settings → General). The window title is always “Siderale Drive”.

### How do I sign out of the account or remove the session from another PC?

Go to **Settings → Account → Sign out of Telegram account (or the account menu at the bottom left)** and confirm. The app unmounts `S:`, detaches the store, attempts server-side logout, clears the local session and returns to the sign-in/QR screen; API credentials, index and settings are kept. Signing in again needs a new QR. **Quit Siderale Drive** only closes the app and does not revoke the session. UI wiring was verified in an isolated demo (7/7); real-account logout was not executed because consent was not given.

### What if my Telegram account is restricted?

Telegram may rate-limit or suspend accounts that use the API intensively or unusually. Siderale Drive uses prudent defaults (bounded upload/download concurrency, delays between chunks, flood-wait handling and an optional speed limit), but responsibility for the account remains with the user. Use it moderately.

### How do I report a bug or a security issue?

For security issues, see [SECURITY.md](../SECURITY.md) and report it privately through [GitHub](https://github.com/skypesuite/siderale-drive/security/advisories/new). For normal bugs, keep the log (Log page → Export) and include the error code and steps to reproduce.

---

## Italiano

### Che cos'è Siderale Drive, in una frase?

Un programma per Windows che monta una vera lettera di unità (predefinita `S:`) e archivia i file dentro i tuoi canali Telegram privati, con indice locale e cifratura opzionale.

### Perché non usare direttamente il cloud di Telegram o i Messaggi salvati?

Telegram è un messenger, non un file system. Non puoi montare i Messaggi salvati come `S:`, non puoi aprirli da Office con percorsi normali e non hai un indice multi-dispositivo con gestione dei conflitti. Siderale Drive aggiunge la semantica dell'unità (percorsi, indice, parti, cache, montaggio, cifratura opzionale) sopra il tuo account Telegram. Non sostituisce Telegram e non è un “Telegram migliore”: è un modo diverso di usare lo spazio che già hai.

### È un prodotto ufficiale di Telegram?

No. È un progetto indipendente che usa l'API ufficiale di Telegram. Non è affiliato, approvato o associato a Telegram.

### Telegram può leggere i miei file?

- **Senza cifratura:** sì. I file sono normali documenti Telegram, quindi i server di Telegram hanno tecnicamente contenuti leggibili, esattamente come qualsiasi documento inviato in una chat.
- **Con la cifratura attiva:** no. I file vengono cifrati sul tuo PC con AES-256-GCM prima del caricamento; Telegram vede solo dati opachi. In cambio servono Siderale Drive e la passphrase (o la chiave di recupero) per leggerli, e non si possono visualizzare nell'app Telegram.

### È sicuro? Qual è il modello di minaccia?

La sessione è protetta con Windows DPAPI e **non viene mai salvata in chiaro** (se DPAPI non è disponibile non viene salvata e dovrai riaccedere). L'endpoint WebDAV locale è solo su loopback con un token casuale, i log sono oscurati, i link esterni sono autorizzati solo verso la documentazione Telegram, non c'è telemetria, il renderer è isolato con una CSP stretta e l'installer non include più la cartella dei test. La cifratura è opzionale e lato client. Però **non** protegge da malware che gira con il tuo utente Windows e, senza cifratura, il contenuto dei file è leggibile da Telegram. Leggi [SECURITY.md](../SECURITY.md).

### E se perdo la passphrase?

Se la cifratura è attiva e perdi **sia** la passphrase **sia** la chiave di recupero, i file cifrati non sono recuperabili. Non esiste reset, backdoor o servizio di recupero. Esporta la chiave di recupero e conservala offline, fuori dal PC.

### Come esporto la chiave di recupero?

Impostazioni → Sicurezza → **Esporta chiave di recupero** (oppure il passo dell'introduzione). Dalla 1.1.0 si apre la finestra di salvataggio di Windows e il file viene scritto **dove decidi tu** — per esempio su una chiavetta USB — con l'avviso di conservarlo offline; se il caveau è bloccato, l'app chiede prima la passphrase (anche all'avvio). Il file esportato `SideraleDrive-RecoveryKey.json` contiene il materiale della chiave in chiaro: conservalo offline e trattalo come una password. Se una vecchia copia è ancora nella cartella dati, l'app la segnala e propone di rimuoverla.

### Cosa succede quando elimino un file?

Dalla 1.1.0 l'eliminazione è un'azione completa: dalla pagina Unità (riga, menu, pannello dettagli, selezione multipla), da Esplora file con `Canc` e dalla pagina Trasferimenti per le voci di trasferimento. Una conferma mostra nome/numero e dimensione e avverte che l'eliminazione è **definitiva**: il file esce subito dall'indice e i suoi messaggi Telegram vengono eliminati; vengono puliti anche cache di lettura, staging e cronologia. Non c'è un cestino.

### Perché un'eliminazione resta «in sospeso»?

Se Telegram non è raggiungibile o risponde con un flood-wait, il file sparisce subito dall'unità ma la pulizia su Telegram resta **in sospeso**: l'app mostra il numero di eliminazioni in sospeso e l'ultimo errore, ritenta da sola (anche dopo un riavvio) finché non riesce e nel frattempo tiene il file nascosto. Non devi fare nulla; se persiste, controlla la connessione e il Registro.

### Cosa sono i log e le «tombe» anonime?

Dalla 1.1.0 il registro locale non contiene nomi di file o percorsi (solo operazione, codice errore, stato e durata; i vecchi log vengono eliminati al primo avvio della 1.1.0) e le tracce di eliminazione nell'indice («tombe») non contengono nome, dimensione o hash: servono solo a propagare le eliminazioni agli altri PC. Entrambi vengono ripuliti automaticamente. Impostazioni → Sicurezza → **Cancella registro e cronologia** rimuove su richiesta registro e cronologia dei trasferimenti.

### Dove salvo la chiave di recupero?

Scegli tu il percorso nella finestra di salvataggio: è consigliata una chiavetta USB o un supporto tenuto offline, fuori dal PC. L'app avvisa che il file va conservato offline e segnala l'eventuale vecchia copia rimasta nella cartella dati.

### E se perdo il PC o si rompe?

Se hai la passphrase o la chiave di recupero, installa Siderale Drive su un altro PC, accedi con lo stesso account Telegram e rileggi i file dal canale. Senza chiave, i file cifrati restano illeggibili.

### È un servizio di backup?

No. È un esperimento di archiviazione personale. Telegram può limitare gli account, i file possono essere eliminati per errore e non c'è un cestino. Conserva sempre copie dei file importanti anche altrove.

### Quanto posso archiviare? Quali sono i limiti?

- Per singolo messaggio Telegram: **2000 MiB** con account base, **4000 MiB** con Premium. Siderale Drive divide i file in messaggi da 16 MiB automaticamente (con margine di sicurezza di 1,9/3,9 GiB per parte).
- Telegram **non dichiara una quota totale** per questo uso: l'interfaccia mostra **spazio usato** e **Illimitato**, senza capacità o percentuali inventate. L'**avviso a 50 GB** è un promemoria di uso responsabile configurabile, non un limite.
- “Illimitato” non significa che Telegram tolleri un uso illimitato: mantieni un uso personale e moderato, perché l'account può essere limitato o ristretto.
- Serve spazio su disco locale per cache e staging dei caricamenti, soprattutto con file molto grandi.

### Perché non vedo più “2 TB” o “Limite Premium”?

Perché Telegram non dichiara una quota totale, quindi mostrarla era inventato. Dalla 1.0.1 (confermato nella 1.0.2) l'interfaccia dello spazio mostra solo i byte usati e l'etichetta **Illimitato**, e la soglia di 50 GB è descritta come promemoria di uso responsabile; nella 1.0.2 la space API restituisce **`limitBytes: null`**. Niente più barra di capacità finta; i limiti reali per singolo messaggio restano (2 GB base / 4 GB Premium).

### Le impostazioni di velocità e concorrenza funzionano?

Sì, dalla 1.0.1: **caricamenti simultanei** (1–2), **download simultanei** (1–4) e **limite di velocità dei caricamenti** (KB/s, 0 = illimitato) sono applicati subito dal motore dei trasferimenti, e il **nome dispositivo** è usato per la sessione Telegram (modificandolo il client si riavvia mantenendo la sessione). I valori sono limitati a intervalli prudenti nelle Impostazioni.

### Perché un file copiato non compare subito nella pagina Unità?

Dalla 1.0.2 la pagina Unità si aggiorna dagli eventi del backend con debounce di 300 ms, ma il file esiste su Telegram solo dopo il write-back/upload di rclone: nelle misure finali 1.0.2 la riga è comparsa dopo **5,4 s** e una cancellazione è sparita dopo **0,33 s**. Il pulsante **Aggiorna** resta disponibile. Se la riga non compare mai, usa **Sincronizzazione → Cerca modifiche ora** e controlla il Registro.

### Che cosa fa «Cerca modifiche ora»?

È la sincronizzazione dell'indice su richiesta della 1.0.2, nella pagina Sincronizzazione. Scarica la generazione remota più recente dell'indice, la unisce ai dati locali, invia forzatamente le modifiche locali in sospeso e riporta la nuova generazione (`{ merged, generation, online }`). È diversa da **Rianalizza** (che rilegge i media Telegram in sola lettura) ed è sicura offline (mostra un avviso senza crash). È stata verificata dal vivo su una sessione reale (toast e generazione riportati).

### Perché anteprime e streaming video sono più veloci?

Le correzioni degli intervalli `getFile` della 1.0.2 (offset allineati a 4096, limiti potenza di due, nessun attraversamento del confine di 1 MiB) e gli intervalli esatti per i file non cifrati evitano di scaricare un'intera parte da 16 MiB per un'anteprima o un seek. Misure a freddo: JPG **74 ms**, PNG **6 ms**, MP4 **8 ms**; VLC su un MP4 720p di 5,5 minuti: avvio/seek 0 s ≈**5,9 s**, seek 150 s ≈**7,4 s**, seek 320 s ≈**6,3 s**. Windows può mettere in cache le anteprime; sul PC di prova non era installato un lettore predefinito (solo VLC/ffmpeg). Il PDF non ha provider di anteprime Windows su quel PC (`0x8004B200`).

### I trasferimenti cifrati sono più veloci?

Sì: lo shim AES/IGE/CTR MIT del progetto è stato ottimizzato nella 1.0.2 (~40× su IGE; ad esempio 0,37 → 14,74 MB/s in cifratura per 512 KiB, chiamata AES da 16 byte 41,5 → 1,04 µs). Formato dei file, chiavi e sicurezza non cambiano. Dettagli tecnici: [aes-ige.md](aes-ige.md).

### Il Test DC di Telegram è utilizzabile per i test?

Al momento no: i server di test accettano la connessione e `auth.sendCode`, ma l'accesso con i numeri riservati restituisce `PHONE_CODE_INVALID`. L'unica fonte ufficiale consultata è <https://core.telegram.org/api/auth#test-accounts> (numeri `99966XYYYY`, codice `XXXXX`, X in 1..3); non viene dichiarata alcuna policy Telegram ulteriore. Per sbloccare serve un account di test pre-registrato o credenziali di test dal pannello my.telegram.org. L'harness è pronto.

### Posso usarlo su più PC?

Sì, con lo stesso account Telegram. L'indice è salvato nel canale e viene interrogato circa una volta al minuto; le eliminazioni si propagano tramite tombe anonime. Per i file cifrati serve lo stesso caveau (stessa passphrase o chiave di recupero importata). Se due PC creano lo stesso nome di file, entrambe le copie vengono conservate (una viene rinominata con `conflitto`). La prova guidata su due PC **non è ancora stata eseguita** (nessun consenso al momento del collaudo); [PROVA_DUE_PC.md](PROVA_DUE_PC.md) è la procedura pronta, non un verbale. Anche il test reale della sincronizzazione in sola lettura **non è stato autorizzato** (solo test automatici).

### Funziona senza WinFsp?

L'app funziona (accesso, elenco, trasferimenti, sincronizzazione, impostazioni), ma senza WinFsp non si può montare la lettera di unità. WinFsp si installa a parte, solo con il tuo consenso, tramite l'MSI ufficiale firmato.

### Perché Windows SmartScreen mi avvisa?

Perché gli eseguibili non sono firmati digitalmente. Verifica l'hash SHA-256 pubblicato con la release (`SHA256SUMS.txt`) e usa **Ulteriori informazioni → Esegui comunque** solo se il file proviene dalla release ufficiale. La firma del codice non è disponibile per la 1.1.0.

### L'app invia qualcosa agli sviluppatori?

No. Non c'è telemetria, né analytics, né report di crash, né controllo aggiornamenti, né server del progetto. Le uniche connessioni in uscita sono verso l'API di Telegram; il montaggio usa un server WebDAV limitato a `127.0.0.1`. I link esterni sono autorizzati solo verso la documentazione Telegram e si aprono solo se li clicchi.

### Dove sono salvati i file e le impostazioni?

I file sono nei tuoi canali Telegram. Impostazioni, indice, cache, staging, log, sessione e descrittore del caveau sono in `%APPDATA%\Siderale Drive` (versione installata) o in `SideraleDriveData` accanto all'eseguibile (portable). Nulla viene salvato nel repository.

### Cosa serve per accedere?

Un account Telegram e le credenziali API (`api_id` / `api_hash`). O la build le include (gli sviluppatori le mettono in `.env.local`, ignorato da git) oppure inserisci le tue **direttamente nella schermata di accesso** con il pulsante **Inserisci credenziali API** (salvate cifrate con DPAPI in `credentials.bin`). Puoi modificarle in seguito anche da Impostazioni → Avanzate. La build di questa release può non includere una chiave: il form nella schermata di accesso esiste proprio per usare una build senza chiave senza ricompilare.

### Posso disattivare la cifratura in seguito?

Solo se non ci sono file cifrati: la disattivazione con file cifrati presenti viene rifiutata, altrimenti quei file diventerebbero illeggibili. Puoi lasciare la cifratura attiva e continuare a usare lo stesso caveau.

### Posso cancellare il canale Telegram quando smetto di usare l'app?

Puoi, ma perdi i file archiviati lì. Se vuoi eliminare i dati, fallo dall'app (o da Telegram) prima di disinstallare. La disinstallazione dell'app non cancella i dati su Telegram.

### Funziona su macOS o Linux?

No. È solo per Windows 10/11 x64, perché il componente per la lettera di unità (WinFsp) è specifico di Windows e l'app è confezionata per Windows.

### Perché l'app è definita “sperimentale”?

Perché la 1.1.0 è una **release di completamento e manutenzione** di un progetto personale, non un prodotto di produzione. Test automatici finali (2026-12-03): **162/162 unit/integration** (inclusi 18 test su eliminazione/privacy, sessione/caveau, recupero e cablaggio UI) e **105/105 mount/WebDAV**; end-to-end su istanza local-test per eliminazione/privacy: **22/22** (`artifacts/e2e-110.json`). **L'eliminazione reale è stata provata dal proprietario** su un account reale: **3 MB caricati** (3 file da 1 MB), tutti e tre eliminati (uno da Unità, uno da Trasferimenti, uno da Esplora file); canale da 1 a 4 messaggi dopo l'upload e a 2 dopo l'eliminazione, indice finale `active=0`, tombe anonime, staging pulito, storico e registro senza nomi; sessione attiva, `S:` montata e vuota (nessun logout/login nella prova; 3 MB totali, limite di 50 MB rispettato). **Cifratura e caveau sono stati verificati solo su un'istanza isolata `--local-test`** (storage mock), non sull'account reale. La **prova reale su due PC non è stata eseguita** (solo guida), il test reale della sincronizzazione in sola lettura **non è stato autorizzato** e il **Test DC** ufficiale di Telegram resta **bloccato** (`PHONE_CODE_INVALID` dopo un `auth.sendCode` riuscito; unica fonte: <https://core.telegram.org/api/auth#test-accounts>). Evidenze complete: [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md) e `artifacts/`. Resta un progetto personale senza contratto di supporto.

### Come aggiorno dalla 1.0.0, 1.0.1 o 1.0.2?

Chiudi l'app, esegui l'installer della 1.1.0 sopra la versione esistente (o sostituisci l'eseguibile portable) e riapri. I dati in `%APPDATA%\Siderale Drive` (o in `SideraleDriveData`) vengono conservati; i log vengono eliminati al primo avvio (il nuovo formato è anonimo) e un'eventuale vecchia chiave di recupero viene segnalata. Vedi [INSTALL_GUIDE.md](INSTALL_GUIDE.md).

### Come chiudo davvero l'app?

Dal menu del tray scegli **Esci**, oppure da Impostazioni → Zona pericolosa → **Esci da Siderale Drive**. Chiudere la finestra di solito riduce l'app nel tray (puoi cambiarlo in Impostazioni → Generale). Il titolo della finestra è sempre “Siderale Drive”.

### Come esco dall'account o rimuovo la sessione da un altro PC?

Vai in **Impostazioni → Account → Esci dall'account Telegram (o il menu account in basso a sinistra)** e conferma. L'app smonta `S:`, scollega l'archivio, tenta il logout lato server, cancella la sessione locale e torna alla schermata di accesso/QR; credenziali API, indice e impostazioni restano salvati. Per rientrare serve un nuovo QR. **Esci da Siderale Drive** chiude solo l'app e non revoca la sessione. Il cablaggio UI è stato verificato in una demo isolata (7/7); il logout sull'account reale non è stato eseguito perché non è stato dato il consenso.

### E se il mio account Telegram viene limitato?

Telegram può limitare o sospendere gli account che usano l'API in modo intensivo o anomalo. Siderale Drive usa valori predefiniti prudenti (concorrenza upload/download limitata, attese tra le parti, gestione dei flood-wait e limite di velocità opzionale), ma la responsabilità dell'account resta dell'utente. Usalo con moderazione.

### Come segnalo un bug o un problema di sicurezza?

Per i problemi di sicurezza vedi [SECURITY.md](../SECURITY.md) e segnalalo in privato tramite [GitHub](https://github.com/skypesuite/siderale-drive/security/advisories/new). Per i bug normali conserva il registro (pagina Registro → Esporta) e includi il codice errore e i passaggi per riprodurre il problema.

---

**Vedi anche / See also:** [Manuale utente](MANUALE_IT.md) · [User manual](MANUAL_EN.md) · [Uso responsabile](USO_RESPONSABILE.md) · [Come è stato costruito](COME_E_STATO_COSTRUITO.md) · [Install guide](INSTALL_GUIDE.md) · [README](../README.md)
