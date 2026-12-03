# Avvertenze e uso responsabile — Responsible use notice

**Siderale Drive 1.1.0** · Documento bilingue / bilingual document
Riferimento per la schermata Informazioni dell'app / Referenced by the app's About screen.

> **Italiano** — Siderale Drive è un progetto personale e sperimentale, non affiliato a Telegram. Usalo con moderazione e a tuo rischio.
>
> **English** — Siderale Drive is a personal, experimental project, not affiliated with Telegram. Use it moderately and at your own risk.

---

## Italiano

### 1. Che cos'è questo avviso

Siderale Drive è un esperimento personale che usa l'**API ufficiale di Telegram** per archiviare file nei tuoi canali privati e montarli come unità di Windows. Questo documento riassume i rischi e le responsabilità di chi lo usa. Leggilo prima di archiviare dati importanti.

**Siderale Drive usa l'API di Telegram ed è un progetto indipendente, non affiliato a Telegram.**

### 2. Uso personale e moderato

- Siderale Drive è pensato per **uso personale** e per un impiego **moderato**: pochi file, archivio occasionale, non caricamenti massivi o automatizzati.
- **Non è un servizio di backup** e non è un servizio di archiviazione di massa. Non usarlo come unica copia di dati importanti.
- La capacità mostrata come **Illimitato** non significa tolleranza illimitata da parte di Telegram: non esiste una quota totale dichiarata, ma l'account può comunque essere limitato o ristretto. L'avviso a 50 GB è solo un promemoria, non un limite.
- Non usarlo per attività che violino i Termini di servizio di Telegram o la legge. Sei l'unico responsabile di come usi il tuo account e delle conseguenze.

### 3. Rischio per l'account Telegram

- Telegram può **limitare, restringere o sospendere** gli account che usano l'API in modo intensivo, automatizzato o anomalo.
- L'app usa valori prudenti (concorrenza di caricamento/download limitata, attese tra le parti, gestione dei flood-wait, limite di velocità opzionale), ma **non può garantire** che il tuo account non venga limitato.
- Le credenziali API (`api_id`/`api_hash`) e l'accesso all'account sono tuoi: custodiscile e non condividerle.

### 4. Cosa vede Telegram

- **Senza cifratura**, i file sono normali documenti Telegram: **sono tecnicamente accessibili ai server di Telegram**, come qualunque file inviato in una chat.
- Anche i **metadati** (nomi dei file, dimensioni, date, struttura delle cartelle) sono visibili a Telegram e, con la cifratura attiva, l'indice inviato al canale viene cifrato.
- **Con la cifratura attiva**, il contenuto dei file è cifrato sul tuo PC: Telegram vede dati incomprensibili. In cambio, i file non sono apribili nell'app Telegram e servono Siderale Drive e la passphrase o la chiave di recupero.
- **Dalla 1.1.0** le eliminazioni viaggiano tra i tuoi PC come «tombe» anonime (senza nome, dimensione o hash) e il registro locale non contiene nomi di file o percorsi.

### 5. Cifratura: vantaggi e rischi

- **Vantaggio:** maggiore privacy; il contenuto non è leggibile senza la tua chiave.
- **Rischio:** **se perdi la passphrase e la chiave di recupero, i file cifrati non sono più recuperabili.** Non esiste reset, backdoor o recupero lato server.
- Esporta la chiave di recupero e conservala in un luogo sicuro e offline, fuori dal PC. Dalla 1.1.0 scegli tu il percorso di esportazione (ad esempio una chiavetta USB) e l'app ti avvisa di tenerla offline; se una vecchia copia resta nella cartella dati, viene segnalata e può essere rimossa. Trattala come una password: non inviarla per email e non lasciarla sul computer che vuoi proteggere.
- Se all'avvio il caveau è bloccato (cifratura attiva ma passphrase non in memoria), l'app chiede subito la passphrase, prima di montare l'unità o leggere file cifrati.
- La cifratura è opzionale e vale per i file caricati mentre è attiva. I file già non cifrati restano non cifrati.
- La disattivazione è rifiutata finché esistono file cifrati, per evitare di renderti impossibile leggerli.

### 6. Conserva sempre una copia

- **Conserva una copia dei file importanti anche altrove** (disco esterno, altro servizio, backup verificato).
- L'eliminazione dall'unità cancella anche i messaggi Telegram e **non c'è un cestino**. Un errore o un guasto può causare perdita di dati.
- **Eliminazione completa (1.1.0).** L'app chiede conferma mostrando nome/numero e dimensione e avverte che l'eliminazione è definitiva. Se Telegram non riesce a eliminare subito (offline, flood-wait), la richiesta resta **in sospeso** e viene ritentata automaticamente, anche dopo un riavvio: in quel momento il file è già sparito dall'unità ma i suoi messaggi potrebbero essere ancora su Telegram. Telegram può rallentare l'eliminazione e il disco SSD locale viene usato per cache/staging durante il lavoro; al termine cache, staging e cronologia del file vengono puliti.
- **Registro e cronologia (1.1.0).** Il registro locale è anonimo (nessun nome di file o percorso) e resta sul tuo PC; puoi cancellare registro e cronologia con **Impostazioni → Sicurezza → Cancella registro e cronologia**. Nulla viene inviato all'autore.
- La disinstallazione dell'app **non** cancella i dati su Telegram; se vuoi eliminarli, fallo prima dall'app o da Telegram.

### 7. Nessuna garanzia

Il software è fornito **“così com'è”**, senza garanzie di alcun tipo, esplicite o implicite, incluse (senza limitazione) le garanzie di commerciabilità, idoneità a uno scopo particolare e non violazione. L'autore non è responsabile di perdite di dati, limitazioni dell'account, danni diretti o indiretti derivanti dall'uso. Vedi la licenza MIT in [LICENSE](../LICENSE).

### 8. Progetto indipendente e marchi

- Siderale Drive **non è affiliato, associato o approvato da Telegram**. “Telegram” è un marchio dei rispettivi titolari e viene usato solo in modo descrittivo.
- Il codice è MIT; nome, logo, icone e grafica sono tutti i diritti riservati. Vedi [TRADEMARK.md](../TRADEMARK.md).
- Le componenti di terze parti (Electron, Chromium, Node.js, React, GramJS, qrcode, rclone, WinFsp) mantengono le proprie licenze: vedi [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).
- **WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos** — <https://github.com/winfsp/winfsp>. Distribuito come installer ufficiale non modificato con l'eccezione FLOSS.

### 9. Segnalazioni

- Per problemi di sicurezza: segnalazione privata su [GitHub](https://github.com/skypesuite/siderale-drive/security/advisories/new) (vedi [SECURITY.md](../SECURITY.md)).
- Per bug o malfunzionamenti: conserva il registro (pagina Registro → Esporta) e descrivi i passaggi.

### 10. In sintesi

Usa Siderale Drive con moderazione, per dati personali non critici, con una copia altrove; attiva la cifratura se vuoi proteggere il contenuto, ma custodisci la chiave di recupero come un tesoro e tienila offline. L'eliminazione è definitiva: se qualcosa non funziona, il registro (anonimo) è il tuo miglior strumento.

---

## English

### 1. What this notice is

Siderale Drive is a personal experiment that uses the **official Telegram API** to store files in your private channels and mount them as a Windows drive. This document summarises the risks and responsibilities of using it. Read it before storing important data.

**Siderale Drive uses the Telegram API and is an independent project, not affiliated with Telegram.**

### 2. Personal, moderate use

- Siderale Drive is intended for **personal use** and **moderate usage**: a few files, occasional archiving, no bulk or automated uploads.
- It is **not a backup service** and not a mass-storage service. Do not use it as the only copy of important data.
- Capacity shown as **Unlimited** does not mean Telegram tolerates unlimited use: there is no declared total quota, but the account can still be rate-limited or restricted. The 50 GB threshold is only a reminder, not a limit.
- Do not use it for activities that violate Telegram's Terms of Service or the law. You are solely responsible for how you use your account and for the consequences.

### 3. Telegram account risk

- Telegram may **rate-limit, restrict or suspend** accounts that use its API intensively, automatically or unusually.
- The app uses prudent defaults (bounded upload/download concurrency, delays between parts, flood-wait handling, an optional speed limit), but it **cannot guarantee** that your account will not be limited.
- The API credentials (`api_id`/`api_hash`) and account access are yours: keep them safe and do not share them.

### 4. What Telegram sees

- **Without encryption**, files are ordinary Telegram documents: **they are technically accessible to Telegram's servers**, like any file sent in a chat.
- **Metadata** (file names, sizes, dates, folder structure) is visible to Telegram as well; with encryption enabled, the index sent to the channel is encrypted.
- **With encryption enabled**, file content is encrypted on your PC: Telegram sees unreadable data. In exchange, files cannot be opened in the Telegram app and require Siderale Drive plus the passphrase or recovery key.
- **Since 1.1.0** deletions travel between your PCs as anonymous tombstones (no name, size or hash) and the local log contains no file names or paths.

### 5. Encryption: benefits and risks

- **Benefit:** more privacy; content cannot be read without your key.
- **Risk:** **if you lose the passphrase and the recovery key, the encrypted files are unrecoverable.** There is no reset, backdoor or server-side recovery.
- Export the recovery key and keep it in a safe, offline place outside the PC. Since 1.1.0 you choose the export destination (for example a USB stick) and the app warns you to keep it offline; if an old copy remains in the data folder it is reported and can be removed. Treat it like a password: do not email it and do not leave it on the computer you want to protect.
- If the vault is locked at startup (encryption enabled but no passphrase in memory), the app asks for the passphrase immediately, before mounting the drive or reading encrypted files.
- Encryption is optional and applies to files uploaded while it is enabled. Files already stored unencrypted stay unencrypted.
- Disabling encryption is refused while encrypted files exist, to avoid making them unreadable.

### 6. Always keep a copy

- **Always keep a copy of important files elsewhere** (external drive, another service, verified backup).
- Deleting from the drive also deletes the Telegram messages, and **there is no trash**. A mistake or a failure can cause data loss.
- **Complete deletion (1.1.0).** The app asks for confirmation showing name/count and size and warns that the deletion is permanent. If Telegram cannot delete immediately (offline, flood-wait), the request stays **pending** and is retried automatically, even after a restart: by then the file is gone from the drive but its messages may still be on Telegram. Telegram may slow the deletion down and the local SSD is used for cache/staging during the work; at the end the file's cache, staging and transfer history are cleaned.
- **Log and history (1.1.0).** The local log is anonymous (no file names or paths) and stays on your PC; you can clear the log and the transfer history with **Settings → Security → Clear log and history**. Nothing is sent to the author.
- Uninstalling the app does **not** delete the data on Telegram; if you want to delete it, do so before uninstalling, from the app or from Telegram.

### 7. No warranty

The software is provided **“as is”**, without warranty of any kind, express or implied, including (without limitation) the warranties of merchantability, fitness for a particular purpose and non-infringement. The author is not liable for data loss, account restrictions or direct or indirect damages arising from its use. See the MIT license in [LICENSE](../LICENSE).

### 8. Independent project and trademarks

- Siderale Drive is **not affiliated with, associated with or endorsed by Telegram**. “Telegram” is a trademark of its respective owner and is used descriptively only.
- The code is MIT; the name, logo, icons and graphics are all rights reserved. See [TRADEMARK.md](../TRADEMARK.md).
- Third-party components (Electron, Chromium, Node.js, React, GramJS, qrcode, rclone, WinFsp) keep their own licenses: see [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).
- **WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos** — <https://github.com/winfsp/winfsp>. Distributed as the unmodified official installer under the FLOSS exception.

### 9. Reporting

- Security issues: private report on [GitHub](https://github.com/skypesuite/siderale-drive/security/advisories/new) (see [SECURITY.md](../SECURITY.md)).
- Bugs and malfunctions: keep the log (Log page → Export) and describe the steps.

### 10. In short

Use Siderale Drive moderately, for non-critical personal data, with a copy elsewhere; enable encryption if you want to protect content, but guard the recovery key like a treasure and keep it offline. Deletion is permanent: if something goes wrong, the (anonymous) log is your best tool.

---

**Vedi anche / See also:** [Manuale utente](MANUALE_IT.md) · [User manual](MANUAL_EN.md) · [FAQ](FAQ.md) · [Come è stato costruito](COME_E_STATO_COSTRUITO.md) · [README](../README.md)
