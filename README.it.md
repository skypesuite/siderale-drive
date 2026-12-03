<p align="center">
  <img src="docs/screenshots/github-banner.png" alt="Siderale Drive — un'unità Windows con dietro i tuoi canali Telegram privati" width="840">
</p>

# Siderale Drive

**Una normale unità di Windows (lettera predefinita `S:`) i cui file vivono dentro i tuoi canali Telegram privati.**

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24783369.svg)](https://doi.org/10.5281/zenodo.24783369)

`v1.1.0` · Windows 10/11 (64 bit) · codice sorgente MIT · progetto personale e sperimentale

▶️ **Video:** [guarda la presentazione su YouTube](https://youtu.be/NFIrrzzNXeQ) · **English:** [README in english](README.md) · **Manuale utente:** [Italiano](docs/MANUALE_IT.md) · [English](docs/MANUAL_EN.md)

> Siderale Drive usa l'API ufficiale di Telegram ed è un progetto indipendente. **Non è affiliato, approvato o associato a Telegram.**

---

## Che cos'è, in un minuto

Immagina una chiavetta USB che vive dentro Telegram.

- In Esplora file vedi un'unità vera, `Siderale Drive (S:)`, come una chiavetta o un disco esterno.
- Copi i file in `S:`. Siderale Drive li divide in pezzetti da 16 MiB, li manda in un **canale privato che è tuo** e si annota cosa ha archiviato.
- Quando riapri un file, Siderale Drive prende i pezzetti e te lo restituisce identico, senza che tu debba fare nulla.
- Se vuoi, attivi il **lucchetto** (la cifratura) con una passphrase: i file vengono resi illeggibili sul tuo PC *prima* di partire, quindi Telegram vede solo dati senza senso.
- Su internet l'app parla solo con Telegram: niente server del progetto, niente account da creare, niente telemetria.

Tutto qui: una lettera di unità normale, con dietro il tuo spazio Telegram.

### Che cosa NON è

- **Non è un sostituto di Telegram.** Per leggere chat e messaggi continua a usare Telegram.
- **Non è un servizio cloud.** Non ci sono server, abbonamenti o account da creare con l'autore.
- **Non è un servizio di backup.** È archiviazione personale: tieni copie dei file importanti anche altrove.
- **Non è un'unità condivisa o per il team.** È pensata per la **stessa persona** sui **suoi PC**.

## Che cosa sa fare

- **Una lettera di unità vera.** Predefinita `S:`, modificabile da `E:` a `Z:`. Funziona in Esplora file, Office, lettori multimediali e programmi da riga di comando.
- **I tuoi canali Telegram privati.** L'app crea un canale privato (nome predefinito `Siderale Drive`) e vi archivia i file come documenti Telegram. Se vuoi, un canale dedicato per ogni cartella principale.
- **Spazio «illimitato», mostrato con onestà.** Telegram non dichiara una quota totale di archiviazione, quindi l'app mostra i **byte usati** e l'etichetta **Illimitato** — non inventa una capacità. L'avviso a 50 GB è un **promemoria di uso responsabile** configurabile, non un limite di Telegram.
- **File grandi divisi in parti.** I file vengono spezzati in messaggi da 16 MiB e riassemblati da soli. Telegram accetta fino a 2000 MiB per messaggio (account base) o 4000 MiB (Premium); l'app pensa lei a dividere.
- **Streaming video e anteprime.** L'unità legge da Telegram solo i pezzi di byte che servono, così un seek in un video o un'anteprima non scaricano tutto il file.
- **Cifratura AES-256 opzionale con passphrase.** I file vengono cifrati sul tuo PC (AES-256-GCM, derivazione con scrypt) prima del caricamento. Hai anche una **chiave di recupero** da esportare.
- **Eliminazione completa.** Elimina dalla pagina Unità (riga, menu, pannello dettagli, selezione multipla) con una conferma che mostra nomi, numero e dimensione; se Telegram non riesce a eliminare subito, l'eliminazione resta **in sospeso** e viene ritentata da sola. Puoi eliminare anche le voci dalla pagina Trasferimenti e cancellare registro e cronologia dalle Impostazioni.
- **Più PC, stesso proprietario.** Lo stesso account Telegram su un altro PC legge lo stesso indice e gli stessi file, con gestione dei conflitti che non cancella mai in silenzio una delle due copie con lo stesso nome.
- **Accesso con QR dal telefono.** La sessione Windows è salvata cifrata con Windows DPAPI; in alternativa puoi accedere con numero di telefono, codice e password di verifica in due passaggi.
- **Sessione cifrata, mai in chiaro.** Nella build di produzione la sessione viene salvata solo con Windows DPAPI; se Windows non può proteggerla, non viene salvata.

## A che cosa serve — e quando NON usarlo

**Serve per:**

- tenere un archivio personale di file che già possiedi;
- spostare file tra i tuoi PC usando il tuo account Telegram;
- provare un esperimento che trasforma lo spazio Telegram in una vera unità Windows;
- chi accetta che sia un progetto personale, senza contratto di supporto.

**NON usarlo:**

- come **unica copia** di dati importanti;
- per caricamenti **massivi, automatici o di massa**;
- come **archivio condiviso o di squadra** tra più persone;
- per dati che non puoi perdere se smarrisci la passphrase *e* la chiave di recupero;
- come sostituto del client Telegram;
- su macOS o Linux (è solo per Windows);
- se non accetti che Telegram possa limitare o restringere gli account che usano l'API in modo intensivo.

## Requisiti

| Requisito | Dettagli |
| --- | --- |
| Sistema operativo | Windows 10 o Windows 11, 64 bit |
| Disco | circa 250 MB per l'applicazione, più spazio libero per cache locale e caricamenti in attesa (configurabile nelle Impostazioni) |
| Connessione | internet, per raggiungere Telegram |
| Account | un account Telegram (base o Premium); i limiti per singolo messaggio dipendono dal piano |
| Permessi | nessun amministratore per l'app; **una conferma UAC** per installare il driver WinFsp (serve solo per la lettera di unità) |

Linux e macOS **non** sono supportati: WinFsp è un componente Windows e l'app è confezionata per Windows x64.

## Cosa aspettarsi: la velocità reale

Siderale Drive è veloce quanto lo permette Telegram. Con un account reale abbiamo misurato **circa 1–1,7 MB/s** (un file da 2,2 GB caricato in circa 20 minuti). Le velocità mostrate nel video di presentazione vengono da una prova simulata e sono più alte. La velocità effettiva dipende dalla tua connessione e dai server di Telegram e non è garantita. Va bene per documenti, foto e video da guardare in streaming; non sostituisce un disco locale né un servizio di backup.

## Installazione, passo per passo

1. **Scarica i file della release** (installer e portable) e, quando pubblicati, verifica gli hash SHA-256 con `SHA256SUMS.txt`.
2. **Avvia l'installer** `Siderale-Drive-Setup-1.1.0.exe` (consigliato) oppure il portable `Siderale-Drive-Portable-1.1.0.exe`.
   - L'installer è **per utente** e non richiede diritti di amministratore per l'applicazione. In caso di aggiornamento conserva i tuoi dati.
   - La versione portable salva tutto in una cartella `SideraleDriveData` **accanto all'eseguibile**: puoi spostare o eliminare quella cartella come un blocco unico.
3. **Avviso SmartScreen:** i file non sono firmati digitalmente, quindi Windows può mostrare *"Windows ha protetto il PC"*. Controlla che il file venga dalla release ufficiale e che l'hash corrisponda, poi scegli **Ulteriori informazioni → Esegui comunque**.
4. **Installa WinFsp** quando l'app lo chiede: l'app include l'MSI ufficiale e non modificato di WinFsp e lo installa solo dopo il tuo consenso e la richiesta UAC di Windows. Senza WinFsp l'app funziona lo stesso, ma non si può montare la lettera di unità.
5. **Accedi** (sezioni successive), apri la pagina **Unità** e premi **Monta**.

Aggiornamento dalla 1.0.x: chiudi l'app, esegui il nuovo installer sopra la versione esistente (o sostituisci l'eseguibile portable) e riapri. I tuoi dati in `%APPDATA%\Siderale Drive` (installata) o `SideraleDriveData` (portable) vengono conservati; la 1.1.0 non cambia il formato dei dati.

Dettagli: [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md).

## Creare il tuo `api_id` su my.telegram.org

Siderale Drive parla con Telegram come applicazione, quindi servono un `api_id` e un `api_hash` propri. Sono **credenziali dell'applicazione**, non la tua password Telegram. Questa guida non mostra mai chiavi reali: sono tue e devono restare segrete.

1. Apri <https://my.telegram.org/apps> in un browser.
2. Accedi con il tuo numero di telefono; il codice di conferma arriva nell'app Telegram.
3. Compila il modulo, per esempio:
   - **App title:** `Siderale Drive`
   - **Short name:** `siderale` (lettere minuscole e numeri)
   - **Platform:** Desktop
   - **Description:** `Unità Windows personale basata sui miei canali Telegram privati`
4. Salva e copia i due valori mostrati:
   - **`api_id`** — un numero;
   - **`api_hash`** — 32 caratteri esadecimali.
5. In Siderale Drive, nella schermata di accesso, premi **Inserisci credenziali API** e incollali (oppure usa Impostazioni → Avanzate dopo l'accesso). Sono salvati cifrati con DPAPI in `credentials.bin` e hanno priorità su eventuali credenziali incluse nella build.

> Tieni privati `api_id`/`api_hash`: identificano l'applicazione che hai registrato. Non salvarli in un repository, non condividere screenshot che li mostrano e non usare le credenziali di altre persone.

Se la build include già le credenziali dell'autore (inserite in fase di build da `.env.local` o variabili d'ambiente, mai nel repository), puoi accedere direttamente. Se la build non ha chiavi incluse, la schermata di accesso mostra un avviso e il modulo qui sopra è esattamente ciò che serve: non devi ricompilare nulla.

## Primo accesso con il codice QR

1. Nella schermata di accesso scegli la lingua (italiano o inglese; `Automatico` segue Windows).
2. Apri Telegram sul telefono → **Impostazioni → Dispositivi → Collega dispositivo desktop** (il percorso può variare leggermente tra versioni di Telegram).
3. Inquadra il codice QR mostrato da Siderale Drive e conferma sul telefono.
4. Se sul tuo account è attiva la verifica in due passaggi, inserisci la password quando richiesto.
5. Fatto: la sessione viene salvata cifrata su questo PC (Windows DPAPI) e ripristinata al prossimo avvio.

Alternativa: scheda **Numero di telefono** (prefisso internazionale, poi il codice, poi la password di verifica in due passaggi se attiva). Se il codice non arriva, usa **Invia di nuovo**; se vedi `E_FLOOD_WAIT`, attendi il tempo indicato.

Se la cifratura è attiva e il caveau è **bloccato**, l'app chiede la passphrase all'avvio prima di poter leggere i file cifrati e montare l'unità.

**Esci dall'account** da Impostazioni → Account (o dal menu account) quando vuoi revocare la sessione di questo PC: l'unità viene smontata, viene tentato il logout lato server, la sessione locale viene cancellata e l'app torna alla schermata QR; credenziali API, indice e impostazioni restano salvati.

## Uso quotidiano

- **Monta / smonta** dalla pagina Unità, dalla barra di stato o dal menu del tray. Con **Monta all'avvio** attivo, l'unità viene montata dopo l'accesso.
- **Copia i file** con Esplora file: i caricamenti passano prima dallo staging locale e partono quando il file viene chiuso. Per file molto grandi serve spazio libero per lo staging finché il caricamento non finisce.
- **Apri, anteprima e streaming.** Windows genera le anteprime e i lettori multimediali leggono il file attraverso l'unità; i tempi misurati sono buoni per i file non cifrati, ma dipendono da account, rete e limiti di Telegram. I file cifrati vengono letti come parti intere e non si possono vedere fuori da Siderale Drive.
- **Rinomina, sposta, copia** come in qualsiasi cartella.
- **Elimina** dalla pagina Unità (azione sulla riga, menu della riga, pannello dettagli o selezione multipla), oppure con `Canc` in Esplora file. Una conferma mostra cosa verrà eliminato (nome, numero di elementi, dimensione) e avverte che l'eliminazione è **definitiva**. I file entrano nella coda di eliminazione di Telegram e spariscono subito dall'indice; vedi [Eliminazione](#eliminazione-completa-e-onesta) qui sotto.
- **L'elenco si aggiorna da solo** dopo modifiche fatte in Esplora file o da un altro PC; il pulsante **Aggiorna** è sempre disponibile.
- **Pagina Trasferimenti:** pausa, riprendi, annulla, riprova e, nella 1.1.0, una colonna **Azioni** con **Elimina** (elimina il file archiviato e toglie la voce) oppure **Annulla ed elimina** per i trasferimenti in corso o in coda (interrompe il trasferimento, elimina le parti caricate, rimuove la voce); **Pulisci completati** toglie dall'elenco quelli finiti.
- **Sincronizzazione → Cerca modifiche ora** scarica la copia più recente dell'indice dal canale, la unisce, invia le modifiche locali in sospeso e riporta la generazione. È diverso da **Rianalizza** (che rilegge i media Telegram in sola lettura) ed è sicuro anche offline.
- **Tray:** chiudendo la finestra l'app può restare nel tray (predefinito) con l'unità montata; **Esci** è sempre disponibile, anche prima dell'accesso.
- **Impostazioni:** lingua, lettera di unità, monta all'avvio, avvio con Windows, riduci nel tray, nome dispositivo, dimensione cache (predefinita 8 GiB), dimensione staging (predefinita 24 GiB), caricamenti/download simultanei, limite di velocità in caricamento, promemoria spazio usato (predefinito 50 GB), nome canale, canali per cartella, cifratura, chiave di recupero, credenziali API, esci dall'account e esci dall'app.

## Cifratura (il lucchetto)

La cifratura è **opzionale** e indipendente da Telegram:

- **Cosa fa:** i file vengono cifrati sul tuo PC con **AES-256-GCM** (derivazione della chiave con scrypt) *prima* del caricamento; Telegram archivia solo dati opachi. Anche il trasporto Telegram usa l'implementazione AES/IGE MIT originale del progetto.
- **Come si attiva:** Impostazioni → Sicurezza → **Attiva cifratura** (oppure l'introduzione iniziale). Scegli una passphrase di almeno 8 caratteri e confermala. L'app mostra l'impronta della chiave.
- **Chiave di recupero:** esportala da Impostazioni → Sicurezza (o dall'introduzione). Viene salvata come file JSON **dove decidi tu**, per esempio su una chiavetta USB, tramite la finestra di salvataggio di Windows. Contiene il materiale della chiave in chiaro: conservala **offline**, trattala come una password, non inviarla per email e non lasciarla sul PC che vuoi proteggere. L'app avvisa che si tratta di dati offline e, se trova un vecchio file della chiave di recupero nella cartella dati, lo segnala e propone di rimuoverlo.
- **Se all'avvio il caveau è bloccato** (cifratura attiva ma passphrase non in memoria), l'app chiede la passphrase prima di usare i file cifrati o montare l'unità.
- **Il rischio, a caratteri cubitali:** **se perdi sia la passphrase sia la chiave di recupero, i file cifrati non sono più recuperabili.** Non esiste reset, backdoor o recupero lato server.
- **Ambito:** la cifratura vale per i file caricati mentre è attiva. I file già archiviati non cifrati restano non cifrati. La disattivazione è rifiutata finché esistono file cifrati.
- I file cifrati non si possono aprire nell'app Telegram e vengono letti come parti intere: il seek su un video cifrato è più lento.

## Eliminazione completa e onesta

La 1.1.0 chiude la lacuna più grande delle versioni precedenti: eliminare un file è ora un'azione di primo livello, non solo un effetto collaterale del montaggio.

- **Dove:** dalla pagina **Unità** (azione sulla riga, menu della riga, pannello dettagli, selezione multipla), da Esplora file con `Canc` e dalla pagina **Trasferimenti** per le voci di trasferimento. Ogni eliminazione chiede conferma, mostrando il nome del file o il numero di elementi selezionati e la dimensione.
- **Cosa succede:** il file esce subito dall'indice (sparisce dall'unità) e i messaggi Telegram che compongono il file vengono eliminati **anche su Telegram**. **Non c'è un cestino**: l'operazione è definitiva.
- **Se Telegram non riesce a eliminare subito** (offline, flood-wait, errore temporaneo), l'eliminazione resta **in sospeso**: l'app la mostra in un banner/stato, continua a ritentare da sola (anche dopo un riavvio) e indica il numero di eliminazioni in sospeso e l'ultimo errore. Il file resta nascosto dall'unità finché la pulizia è in sospeso.
- **Pulizia locale:** vengono puliti anche la cache di lettura, lo staging dei caricamenti e la cronologia dei trasferimenti del file eliminato, così il disco locale non ne conserva una copia.
- **Privacy delle eliminazioni:** l'indice registra **tombe anonime** (senza nome, dimensione o hash), appena sufficienti a propagare l'eliminazione agli altri tuoi PC; vengono ripulite automaticamente dopo 7 giorni.
- **Cronologia e registro:** Impostazioni → Sicurezza → **Cancella registro e cronologia** rimuove il registro locale e la cronologia dei trasferimenti conclusi (i trasferimenti attivi e le eliminazioni in sospeso restano; puoi svuotare anche dalle pagine Registro/Trasferimenti, dove disponibile).

Limiti onesti: Telegram esegue l'eliminazione vera in modo asincrono e può rallentarla con i flood-wait, quindi lo stato «in sospeso» per un po' è normale; con eliminazioni molto grandi il disco SSD locale viene usato per staging/cache e i tentativi possono continuare a scrivere per un po'. Eliminare un file non elimina il canale, e i file archiviati in altri canali Telegram del tuo account non vengono toccati.

## Più PC, un solo proprietario

- Installa Siderale Drive su un altro PC e accedi con lo **stesso account Telegram** e lo stesso caveau (passphrase o chiave di recupero importata) per i file cifrati.
- L'indice è salvato sia in locale sia nel canale dell'unità; le modifiche compaiono sull'altro PC in genere **entro circa un minuto**, oppure subito con **Sincronizzazione → Cerca modifiche ora**.
- Se due PC creano lo stesso nome nella stessa cartella, **entrambe le copie vengono conservate**: una viene rinominata con il suffisso `(conflitto AAAA-MM-GG)`. Nulla viene cancellato in silenzio.
- Le eliminazioni si propagano agli altri PC tramite le tombe anonime descritte sopra.
- L'unità è pensata per **un solo scrittore alla volta**: evita di modificare lo stesso file da due PC contemporaneamente.

**Stato onesto:** il percorso multi-PC è coperto da test automatici a due indici e da una guida pronta, ma la **prova reale su un secondo PC non è stata eseguita** (mancava il consenso al momento del collaudo); [docs/PROVA_DUE_PC.md](docs/PROVA_DUE_PC.md) è la procedura, non un verbale di collaudo.

## Privacy e dati locali

- **Nessuna telemetria, nessuna statistica, nessun report di crash, nessun controllo aggiornamenti, nessun server del progetto.** Le uniche connessioni in uscita sono verso l'API di Telegram; il montaggio usa un server WebDAV limitato a `127.0.0.1`.
- **Registro anonimo nella 1.1.0:** i log non contengono più nomi di file o percorsi (i log vecchi vengono eliminati al primo avvio della 1.1.0) e conservano solo ciò che serve a diagnosticare (operazione, codice errore, stato, durata). I valori sensibili vengono oscurati.
- **Sessione e credenziali API** sono cifrate con Windows DPAPI. La sessione **non viene mai scritta in chiaro**; la build di produzione non ha fallback in chiaro.
- **I link esterni** sono autorizzati solo verso la documentazione Telegram e si aprono solo se li clicchi.
- **I dati locali** stanno in `%APPDATA%\Siderale Drive` (installata) o `SideraleDriveData` accanto all'eseguibile (portable): impostazioni, indice, cache, staging, log, sessione, descrittore del caveau. Nulla viene scritto nel repository.
- Senza cifratura i file sono normali documenti Telegram e sono **tecnicamente accessibili a Telegram**. Con la cifratura il contenuto è illeggibile senza la tua passphrase o chiave di recupero.

Dettagli: [SECURITY.md](SECURITY.md) · [docs/USO_RESPONSABILE.md](docs/USO_RESPONSABILE.md).

## Domande frequenti (brevi)

- **È gratis?** Sì. Il codice è MIT; usi il tuo account e il tuo spazio Telegram.
- **Serve un mio `api_id`?** Solo se la build non ha una chiave inclusa. La schermata di accesso ti fa inserire le tue credenziali; non serve ricompilare.
- **Dove finiscono i file?** In un canale privato creato nel tuo account Telegram; l'app non li manda mai a server del progetto.
- **E se perdo la passphrase?** I file cifrati diventano illeggibili, a meno che tu abbia esportato la chiave di recupero. Esportala e conservala offline.
- **È un backup?** No. Tieni copie dei file importanti anche altrove; l'eliminazione è definitiva e non c'è un cestino.
- **Funziona senza WinFsp?** L'app funziona, ma non si può montare la lettera di unità.
- **Posso usarlo su due PC?** Sì, stesso account (e stesso caveau per i file cifrati); leggi lo stato onesto qui sopra.
- **Perché Windows SmartScreen mi avvisa?** Gli eseguibili non sono firmati digitalmente.
- **Telegram vede i miei file?** Senza cifratura sì (sono normali documenti). Con la cifratura no, ma perdere passphrase e chiave di recupero significa perdere i file.
- **E l'«illimitato»?** Telegram non dichiara una quota totale; l'app mostra i byte usati e **Illimitato**, con un promemoria configurabile. Non è una garanzia contro i limiti dell'account.

La FAQ completa bilingue è in [docs/FAQ.md](docs/FAQ.md).

## Uso responsabile

> **Siderale Drive è un progetto personale e sperimentale. Usalo con moderazione e a tuo rischio.**
>
> - **Non è un servizio di backup**: conserva sempre una copia dei file importanti anche altrove.
> - Telegram può **limitare, restringere o sospendere** gli account che usano l'API in modo intensivo o anomalo; l'account è solo tuo.
> - «Illimitato» nell'interfaccia non significa tolleranza illimitata da parte di Telegram: mantieni un uso personale e moderato.
> - Senza cifratura i file sono normali documenti Telegram e sono **tecnicamente accessibili a Telegram**.
> - Con la cifratura, perdere la passphrase **e** la chiave di recupero significa perdere i file.
> - Il software è fornito **senza garanzie di alcun tipo**.
> - **Non è affiliato a Telegram** e usa l'API ufficiale.

Leggi l'avviso completo: [docs/USO_RESPONSABILE.md](docs/USO_RESPONSABILE.md).

## Stato del progetto e limiti onesti (1.1.0)

Siderale Drive 1.1.0 è una **release di completamento e manutenzione di un prototipo personale**, non un prodotto pronto per la produzione.

- **Novità 1.1.0:** eliminazione completa (azioni nella pagina Unità, selezione multipla, pannello dettagli, eliminazione trasferimenti, conferme, stato in sospeso e retry, pulizia locale, tombe anonime), registro anonimo, «Cancella registro e cronologia», esportazione della chiave di recupero con **Salva con nome** sul percorso scelto (mai nella cartella dati dell'app) con avviso offline e gestione del vecchio file, richiesta della passphrase all'avvio con caveau bloccato, header `SPDX-License-Identifier: MIT` sui file sorgente e build di produzione senza fallback di sessione in chiaro.
- **Test automatici (finali, 2026-12-03):** **162/162 unit/integration** (inclusi 18 nuovi test su eliminazione/privacy, sessione/caveau, recupero e cablaggio UI) e **105/105 mount/WebDAV**. End-to-end su istanza local-test per eliminazione/privacy: **22/22** (`artifacts/e2e-110.json`) — eliminazione di un file da Unità, di una cartella ricorsiva, di una multiselezione, da Trasferimenti completato, annulla+elimina di un trasferimento in corso, `DELETE` da Esplora file, log senza nomi, tombe anonime, staging pulito, cancella registro/cronologia.
- **Prova reale di eliminazione (eseguita dal proprietario):** **3 MB caricati** (3 file da 1 MB) e **tutti e tre eliminati** — uno da Unità, uno da Trasferimenti, uno da Esplora file via `S:`. Il canale Telegram è passato da 1 messaggio di base a 4 dopo l'upload e a 2 dopo l'eliminazione; nessuno dei 3 file di prova è presente. Stato finale: indice `active=0`, **21 tombe anonime**, staging pulito, storico trasferimenti e registro senza nomi; la sessione è rimasta attiva e `S:` montata e vuota. Totale caricato in questa release: **3 MB** (limite di 50 MB rispettato). La prova ha usato la sessione esistente: nessun logout/login sull'account reale.
- **Non eseguito / limitato:** cifratura e caveau verificati solo su un'istanza isolata `--local-test` (storage mock), **non sull'account reale**; la **prova reale su un secondo PC non è stata eseguita** (solo guida); il **Test DC** ufficiale di Telegram resta **bloccato** al passaggio di accesso (`auth.sendCode` riesce, l'accesso con i numeri riservati restituisce `PHONE_CODE_INVALID`; unica fonte ufficiale consultata <https://core.telegram.org/api/auth#test-accounts>, numeri `99966XYYYY`, codice `XXXXX`, X in 1..3).
- **Altri limiti:** solo Windows 10/11 x64; binari non firmati (SmartScreen); nessun aggiornamento automatico; WinFsp va installato a parte con consenso; valgono i limiti per singolo messaggio di Telegram; velocità di anteprime/streaming dipendono da account, rete e cache; i file cifrati non si vedono fuori da Siderale Drive; un solo scrittore per volta; l'eliminazione non ha cestino; per cache e staging serve spazio su SSD locale; la sovrascrittura sicura dei dati locali in staging è best-effort su SSD/NTFS (la difesa reale è la cifratura) e la conservazione dei dati eliminati sui server Telegram è decisa da Telegram e non verificabile dall'app.
- **Evidenze complete:** il report di collaudo 1.1.0 — [TEST_REPORT_1.1.0.md](docs/TEST_REPORT_1.1.0.md).

**Conserva una copia di tutto ciò che è importante. Non usare Siderale Drive come unica copia dei tuoi dati.**

## Licenza, marchio e avvisi

- **Codice sorgente:** MIT — vedi [LICENSE](LICENSE) e [NOTICE](NOTICE).
- **Copyright:** © 2026 Ismaele Ballarin.
- **Marchio e asset visivi:** il nome "Siderale Drive", il logo, le icone e la grafica in `assets/brand` e le schermate in `docs/screenshots` sono **tutti i diritti riservati**; **non** sono coperti dalla licenza MIT. Le redistribuzioni modificate devono usare un nome diverso e asset visivi diversi. Vedi [TRADEMARK.md](TRADEMARK.md).
- **Componenti di terze parti:** Electron, Chromium, Node.js, React, GramJS, qrcode, rclone e WinFsp mantengono le proprie licenze; vedi [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). L'albero delle dipendenze di produzione non contiene codice GPL/AGPL: il pacchetto AES GPL prima trascinato da GramJS è stato sostituito dall'implementazione MIT originale del progetto in `vendor/aes-ige`.
- **Telegram:** "Telegram" è un marchio dei rispettivi titolari. Il progetto usa l'API ufficiale e non è affiliato a Telegram.
- **Clean room:** nessun codice è stato copiato da altri progetti di unità Telegram; l'implementazione è stata scritta dalla documentazione pubblica dell'API di Telegram e dalle librerie di terze parti elencate.
- **Assistenza AI:** sviluppato con assistenza AI — Claude come supervisore tecnico, DeepSeek per sviluppo e test (vedi [AUTHORS](AUTHORS)).

## Autore e come citare

**Ismaele Ballarin** — [github.com/skypesuite](https://github.com/skypesuite)

Se usi o citi Siderale Drive, per favore cita così:

- citazione leggibile da macchina: [CITATION.cff](CITATION.cff);
- metadati Zenodo: [.zenodo.json](.zenodo.json);
- DOI Zenodo (tutte le versioni): [10.5281/zenodo.24783369](https://doi.org/10.5281/zenodo.24783369) · versione 1.1.0: [10.5281/zenodo.24783370](https://doi.org/10.5281/zenodo.24783370);
- Software Heritage: archivio permanente del codice sorgente ([archive.softwareheritage.org](https://archive.softwareheritage.org/browse/origin/?origin_url=https://github.com/skypesuite/siderale-drive)).

Storia del progetto e decisioni: [docs/COME_E_STATO_COSTRUITO.md](docs/COME_E_STATO_COSTRUITO.md).

## Link e documentazione

| Link / documento | Contenuto |
| --- | --- |
| Repository GitHub | [github.com/skypesuite/siderale-drive](https://github.com/skypesuite/siderale-drive) |
| Canale YouTube | [Video di presentazione su YouTube](https://youtu.be/NFIrrzzNXeQ) |
| [docs/MANUALE_IT.md](docs/MANUALE_IT.md) | Manuale utente italiano, passo per passo |
| [docs/MANUAL_EN.md](docs/MANUAL_EN.md) | Manuale utente in inglese, passo per passo |
| [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md) | Guida a installazione / aggiornamento / disinstallazione / portable (IT/EN) |
| [docs/PROVA_DUE_PC.md](docs/PROVA_DUE_PC.md) | Procedura di prova su due PC (IT, solo guida — non eseguita) |
| [docs/DEV_GUIDE.md](docs/DEV_GUIDE.md) | Guida per sviluppatori: build, test, struttura |
| [docs/FUNZIONI_UI.md](docs/FUNZIONI_UI.md) | Inventario funzioni UI (IT) |
| [docs/FAQ.md](docs/FAQ.md) | Domande frequenti bilingui |
| [docs/USO_RESPONSABILE.md](docs/USO_RESPONSABILE.md) | Avvertenze e uso responsabile (IT/EN) |
| [docs/COME_E_STATO_COSTRUITO.md](docs/COME_E_STATO_COSTRUITO.md) | Storia 1.0.0 → 1.1.0, difetti trovati e corretti, architettura, decisioni |
| [docs/aes-ige.md](docs/aes-ige.md) | Shim AES/IGE/CTR MIT: correttezza e benchmark |
| [docs/telegram-layer.md](docs/telegram-layer.md) | Note di progetto del livello Telegram |
| [docs/mount-architecture.md](docs/mount-architecture.md) | Architettura del montaggio Windows e modello di sicurezza |
| [SECURITY.md](SECURITY.md) | Politica di sicurezza e modello di minaccia |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Componenti inclusi, versioni, licenze |
| [CHANGELOG.md](CHANGELOG.md) | Storico delle release |
| [TEST_REPORT_1.1.0.md](docs/TEST_REPORT_1.1.0.md) | Report di collaudo 1.1.0: suite, e2e e prova reale di eliminazione *(pubblicato con la release)* |
| [CITATION.cff](CITATION.cff) · [.zenodo.json](.zenodo.json) | Citazione e metadati Zenodo |

---

## English

**Siderale Drive** mounts a real Windows drive letter (default `S:`) and stores your files in your own private Telegram channels: local index, large files split into 16 MiB parts, video streaming, optional AES-256 encryption with a passphrase, complete deletion with retries, multi-PC use by the same owner and QR sign-in from your phone.

**Siderale Drive uses the Telegram API and is an independent project, not affiliated with Telegram.**

Read the [full English README](README.md), the [user manual](docs/MANUAL_EN.md), the [FAQ](docs/FAQ.md) and the [responsible-use notice](docs/USO_RESPONSABILE.md).

> **1.1.0 status.** Completion release of a personal prototype: permanent deletion with a "pending" state and automatic retries, anonymous logs, recovery-key export to a chosen path, passphrase prompt at startup when the vault is locked. Real deletion was tested by the owner; encryption was verified only in a `--local-test` instance; the real two-PC test was not executed; the official Test DC remains blocked (`PHONE_CODE_INVALID` at the test sign-in step, source <https://core.telegram.org/api/auth#test-accounts>). Details in [Project status and honest limits](#project-status-and-honest-limits-110) and [docs/COME_E_STATO_COSTRUITO.md](docs/COME_E_STATO_COSTRUITO.md).
