# Manuale utente — Siderale Drive 1.1.0

**Siderale Drive usa l'API di Telegram ed è un progetto indipendente, non affiliato a Telegram.**

Questo manuale è pensato per chi usa Siderale Drive senza essere uno sviluppatore: spiega come installarlo, accedere, montare l'unità e gestire i file, con attenzione ai rischi dell'uso e della cifratura.

> **Novità della 1.1.0.** L'eliminazione diventa un'azione completa e visibile: dalla pagina Unità (riga, menu, pannello dettagli, selezione multipla), da Esplora file e dalla pagina Trasferimenti, con conferme che mostrano nome, numero di elementi e dimensione. Se Telegram non riesce a eliminare subito (offline o flood-wait) l'eliminazione resta **in sospeso**, viene ritentata da sola anche dopo un riavvio e lo stato è visibile in un banner. In Impostazioni → Sicurezza ci sono **Cancella registro e cronologia** e l'esportazione della chiave di recupero **su un percorso scelto** (ad esempio una chiavetta USB) con avviso di conservazione offline; all'avvio, se la cifratura è attiva e il caveau è bloccato, l'app chiede subito la passphrase. Il registro e le «tombe» dell'indice sono ora **anonimi** (niente nomi di file, percorsi, dimensioni o hash). Restano valide le funzioni della 1.0.2 (lista in tempo reale, «Cerca modifiche ora», streaming/anteprime veloci, logout dell'account, esportazione della chiave dall'app sbloccata) e della 1.0.1 (archivio Telegram reale collegato, errori tradotti con suggerimento, spazio solo usato + **Illimitato**, sessione solo DPAPI, link esterni in allowlist, impostazioni reali, titolo finestra costante).

> **Stato del collaudo (1.1.0).** Test automatici finali (2026-12-03): **162/162 unit/integration** (inclusi 18 test su eliminazione/privacy, sessione/caveau, recupero e cablaggio UI) e **105/105 mount/WebDAV**; end-to-end su istanza `--local-test` per eliminazione/privacy: **22/22** (`artifacts/e2e-110.json`). **Eliminazione reale: provata dal proprietario** su un account Telegram reale: **3 MB caricati** (3 file da 1 MB), **tutti e tre eliminati** — uno da Unità, uno da Trasferimenti, uno da Esplora file; il canale Telegram è passato da 1 messaggio di base a 4 dopo l'upload e a 2 dopo l'eliminazione, senza file di prova residui. Stato finale: indice `active=0`, **19 tombe anonime**, staging pulito, storico e registro senza nomi; sessione rimasta attiva e `S:` montata e vuota. Totale caricato in questa release: **3 MB** (limite di 50 MB rispettato); la prova ha usato la sessione esistente, senza logout/login. **Cifratura e caveau: verificati solo su un'istanza isolata `--local-test`** con storage mock (5/5 controlli: attivazione, caveau bloccato dopo riavvio, prompt all'avvio, sblocco, montaggio), **non sull'account reale**. **Prova reale su un secondo PC: non eseguita** (consenso assente); [PROVA_DUE_PC.md](PROVA_DUE_PC.md) è una procedura pronta, non un verbale. **Test DC ufficiale di Telegram: bloccato** al passaggio di accesso (`auth.sendCode` riesce, l'accesso con i numeri riservati restituisce `PHONE_CODE_INVALID`); unica fonte ufficiale consultata <https://core.telegram.org/api/auth#test-accounts> (numeri `99966XYYYY`, codice `XXXXX`, X in 1..3). Evidenze e dettagli nel [report 1.1.0](TEST_REPORT_1.1.0.md).

> **Leggi prima queste avvertenze**
>
> - Siderale Drive è un **progetto personale e sperimentale**. Non è un servizio di backup e non sostituisce una copia di sicurezza dei tuoi dati.
> - Telegram può limitare o sospendere gli account che usano l'API in modo intensivo o anomalo. L'uso è a tuo rischio.
> - Senza cifratura, i file sono normali documenti Telegram e sono **tecnicamente accessibili a Telegram**.
> - Con la cifratura, **se perdi la passphrase e la chiave di recupero i file non sono più recuperabili**.
> - Il software è fornito **senza garanzie di alcun tipo**. Conserva sempre una copia dei file importanti anche altrove.
>
> L'avviso completo è in [USO_RESPONSABILE.md](USO_RESPONSABILE.md).

## Indice

1. [Che cos'è Siderale Drive](#1-che-cosè-siderale-drive)
2. [Requisiti](#2-requisiti)
3. [Installazione](#3-installazione)
4. [Primo avvio e accesso](#4-primo-avvio-e-accesso)
5. [L'interfaccia](#5-linterfaccia)
6. [Montare l'unità](#6-montare-lunità)
7. [Lavorare con i file](#7-lavorare-con-i-file)
8. [Trasferimenti](#8-trasferimenti)
9. [Sincronizzazione](#9-sincronizzazione)
10. [Cifratura](#10-cifratura)
11. [Impostazioni](#11-impostazioni)
12. [Più PC](#12-più-pc)
13. [Spazio e avvisi](#13-spazio-e-avvisi)
14. [Dati locali e privacy](#14-dati-locali-e-privacy)
15. [Problemi comuni e codici errore](#15-problemi-comuni-e-codici-errore)
16. [Disinstallazione](#16-disinstallazione)
17. [Uso responsabile](#17-uso-responsabile)
18. [Domande frequenti](#18-domande-frequenti)
19. [Glossario](#19-glossario)

---

## 1. Che cos'è Siderale Drive

Siderale Drive è un programma per Windows che crea una **unità vera** (di solito `S:`) e la riempie con i file che tieni nei **tuoi canali Telegram privati**.

In pratica:

- apri Esplora file e vedi `Siderale Drive (S:)` come qualsiasi altro disco;
- copi lì i file: il programma li divide in parti da 16 MiB, le invia al tuo canale Telegram privato e tiene un indice di cosa hai archiviato;
- quando riapri un file, il programma ricompone le parti e te lo restituisce;
- se attivi la cifratura, i file vengono cifrati sul tuo PC prima di partire: su Telegram restano illeggibili;
- puoi **eliminare** i file dall'unità (o le voci dalla pagina Trasferimenti) con una conferma: l'eliminazione è definitiva e, se Telegram non è raggiungibile, resta in sospeso e viene ritentata da sola.

Siderale Drive **non è**:

- un client Telegram alternativo: per leggere i messaggi continui a usare Telegram;
- un servizio cloud: non ci sono server del progetto, abbonamenti o account da creare;
- un sistema di backup: è un modo comodo di usare il tuo spazio Telegram come unità di lavoro, con i limiti descritti in questo manuale.

![Schermata di accesso](screenshots/login.png)

## 2. Requisiti

| Requisito | Dettagli |
| --- | --- |
| Sistema operativo | Windows 10 o Windows 11, 64 bit |
| Spazio su disco | circa 250 MB per l'applicazione; in più lo spazio per cache e caricamenti in attesa (vedi Impostazioni) |
| Connessione | internet, per raggiungere Telegram |
| Account | un account Telegram (base o Premium) |
| Permessi | nessun amministratore per l'app; **una conferma UAC** per installare WinFsp, il componente che crea la lettera di unità |

Se non hai un account Telegram, non puoi usare Siderale Drive: l'app non crea account e non ha un proprio servizio.

## 3. Installazione

Scarica i file della release:

- `Siderale-Drive-Setup-1.1.0.exe` — installer classico (consigliato);
- `Siderale-Drive-Portable-1.1.0.exe` — versione portable.

Verifica, se possibile, gli hash SHA-256 pubblicati con la release (`SHA256SUMS.txt`; vedi [INSTALL_GUIDE.md](INSTALL_GUIDE.md)).

Se stai **aggiornando dalla 1.0.0, dalla 1.0.1 o dalla 1.0.2**, chiudi prima l'app e i trasferimenti: l'aggiornamento conserva i dati locali in `%APPDATA%\Siderale Drive` (o in `SideraleDriveData` per la portable). I vecchi registri vengono eliminati al primo avvio (il nuovo formato è anonimo) e un eventuale vecchio file della chiave di recupero nella cartella dati viene segnalato e può essere rimosso.

### 3.1 Installer

1. Fai doppio clic su `Siderale-Drive-Setup-1.1.0.exe`.
2. Se Windows mostra un avviso SmartScreen, vedi il punto 3.3.
3. Scegli la cartella di installazione, se vuoi, e completa la procedura. L'installer è **per utente** e non richiede diritti di amministratore per l'applicazione.
4. Al termine puoi avviare Siderale Drive dal menu Start o dal collegamento sul desktop.

### 3.2 Portable

1. Fai doppio clic su `Siderale-Drive-Portable-1.1.0.exe`.
2. Il programma salva i dati in una cartella `SideraleDriveData` **accanto all'eseguibile**. Se sposti la cartella con l'eseguibile e `SideraleDriveData`, porti con te tutto; se elimini l'eseguibile e la cartella, elimini anche i dati locali.

La versione portable è utile per provare il programma senza installarlo. La versione installer è consigliata per l'uso quotidiano.

### 3.3 Avviso di Windows SmartScreen

I file non sono firmati digitalmente, quindi Windows può mostrare:

> Windows ha protetto il PC — App sconosciuta

Se hai scaricato il file dalla release ufficiale e l'hash corrisponde:

1. clicca **Ulteriori informazioni**;
2. clicca **Esegui comunque**;
3. prosegui con l'installazione.

Se non sei sicuro della provenienza del file, **non** eseguirlo: scarica di nuovo dalla release ufficiale e confronta l'hash.

### 3.4 WinFsp: il componente per la lettera di unità

Per creare una lettera di unità vera, Windows ha bisogno del driver **WinFsp**. Siderale Drive include il pacchetto ufficiale di WinFsp e lo installa solo con il tuo consenso:

1. Apri la pagina **Unità**. Se WinFsp manca, compare un riquadro con il pulsante **Installa componente**.
2. Cliccalo e leggi il messaggio: spiega che verrà installato un driver kernel open source ufficiale del progetto WinFsp.
3. Conferma la richiesta di Windows (UAC). È l'unica volta che serve un'autorizzazione di amministratore.
4. Attendi la fine dell'installazione. Se compare un messaggio di riuscita, la lettera di unità è disponibile.

Se **rifiuti**:

- l'app continua a funzionare: accesso, elenco file, trasferimenti, sincronizzazione e impostazioni restano utilizzabili;
- **non** puoi montare la lettera di unità, quindi non puoi usare Esplora file come se fosse un disco.

Puoi riprovare quando vuoi dalla stessa pagina. Il programma non installa mai nulla in modo silenzioso.

> WinFsp - Windows File System Proxy, Copyright (C) Bill Zissimopoulos — <https://github.com/winfsp/winfsp>. WinFsp è distribuito con GPLv3 e un'eccezione per il software FLOSS; qui è l'installer ufficiale non modificato, non collegato a Siderale Drive. Dettagli in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

## 4. Primo avvio e accesso

### 4.1 Lingua

Nella schermata di accesso puoi cambiare lingua (italiano/inglese). Con **Automatico** l'app segue la lingua di Windows. La lingua si può cambiare anche dopo, in Impostazioni → Generale.

### 4.2 Accesso con codice QR (consigliato)

1. Apri Telegram sul telefono.
2. Vai in **Impostazioni → Dispositivi → Collega dispositivo desktop** (il percorso può variare leggermente tra versioni e sistemi).
3. Inquadra il codice QR mostrato da Siderale Drive.
4. Conferma sul telefono.

Il codice si rigenera da solo dopo circa 30 secondi; se scade, usa **Rigenera codice**. Se sul tuo account è attiva la verifica in due passaggi, dopo la scansione ti verrà chiesta la password: inseriscila nella schermata che compare.

### 4.3 Accesso con numero di telefono (alternativa)

1. Scegli la scheda **Numero di telefono**.
2. Inserisci il numero con il prefisso internazionale, ad esempio `+39 333 123 4567`, e premi **Invia codice**.
3. Inserisci il codice ricevuto da Telegram e premi **Verifica**.
4. Se hai la verifica in due passaggi, inserisci la password e premi **Accedi**.

Se il codice non arriva, controlla il numero e riprova con **Invia di nuovo**. Se ricevi `E_FLOOD_WAIT`, attendi qualche minuto: Telegram ha temporaneamente limitato i tentativi.

### 4.4 Sessione, passphrase e uscita

- La sessione viene salvata **solo su questo PC**, cifrata con Windows DPAPI; al prossimo avvio non devi rifare l'accesso.
- La sessione **non viene mai salvata in chiaro**. Nella build di produzione non esiste un fallback in chiaro: se Windows non può proteggerla (DPAPI non disponibile), l'app non la salva e al prossimo avvio dovrai riaccedere. È una scelta di sicurezza, non un errore.
- **Cifratura bloccata all'avvio (1.1.0).** Se la cifratura è attiva ma il caveau è bloccato (la passphrase non è in memoria), all'avvio l'app chiede subito la passphrase, prima di montare l'unità o di leggere file cifrati. Puoi rimandare con **Più tardi**, ma finché non sblocchi il caveau i file cifrati restano inaccessibili.
- **Esci** chiude l'app: se l'unità è montata viene smontata e i trasferimenti in corso messi in pausa. **Non revoca** la sessione lato Telegram.
- **Esci dall'account Telegram** (Impostazioni → Account o menu account in basso a sinistra, con conferma; dalla 1.0.2) è l'azione che scollega davvero l'account: smonta `S:`, scollega l'archivio, tenta il logout lato server, cancella la sessione locale e torna alla schermata di accesso/QR. **Credenziali API, indice e impostazioni restano salvati**; per rientrare serve un nuovo codice QR. Si usa da Impostazioni → Zona pericolosa; dal tray resta disponibile solo **Esci** (chiusura dell'app).

### 4.5 Avviso «API di Telegram non configurata»

Siderale Drive deve essere registrato come applicazione presso Telegram: servono un `api_id` e un `api_hash` creati su <https://my.telegram.org/apps>. In una build **senza chiave inclusa** compare l'avviso:

> API di Telegram non configurata

con il pulsante **Come ottenere un api_id** e il pulsante **Inserisci credenziali API**.

1. Clicca **Inserisci credenziali API**.
2. Inserisci `api_id` (numero) e `api_hash` (32 caratteri esadecimali) e premi **Salva credenziali**.
3. Dopo il salvataggio chiudi e clicca **Rigenera codice QR**: ora il login funziona.
4. Le credenziali sono salvate cifrate con DPAPI in `credentials.bin` e hanno priorità su quelle incluse nella build. Puoi modificarle o rimuoverle anche da **Impostazioni → Avanzate** dopo l'accesso.

Questo significa che **la build di questa release non deve essere ricompilata** per usare le tue credenziali.

### 4.6 Introduzione iniziale (onboarding)

Al primo accesso compare una breve introduzione:

1. **Benvenuto**: spiega cosa fa il programma;
2. **Sicurezza**: puoi attivare subito la cifratura con una passphrase (almeno 8 caratteri) oppure scegliere **Non ora**;
3. **Chiave di recupero**: se attivi la cifratura, esporta la chiave di recupero scegliendo tu il percorso (meglio una chiavetta USB) e conservala fuori dal PC.

Puoi completare o modificare tutto in seguito dalle Impostazioni.

## 5. L'interfaccia

Dopo l'accesso trovi una navigazione laterale:

| Voce | Cosa contiene |
| --- | --- |
| **Unità** | Stato dell'unità, montaggio, spazio, elenco cartelle/file, dettagli del file selezionato |
| **Trasferimenti** | Caricamenti e download con avanzamento, velocità, tempo stimato e azioni |
| **Sincronizzazione** | Scelta dei canali da indicizzare in sola lettura, stato della scansione |
| **Impostazioni** | Generale, unità e cache, prestazioni, sicurezza, sincronizzazione, avanzate |
| **Registro** | Attività, avvisi ed errori dell'app (con esportazione) |
| **Informazioni** | Versioni, licenza, avvisi e collegamenti ai manuali |

In basso c'è la **barra di stato**: connessione a Telegram, stato dell'unità, spazio usato (con etichetta **Illimitato**) e velocità di trasferimento. Il menu della finestra (in alto) permette di cambiare pagina; `Ctrl+1…6` funziona da scorciatoia. Il **titolo della finestra è sempre “Siderale Drive”**; la pagina corrente è indicata nella barra del titolo dell'app.

La lingua si può cambiare in ogni momento dalla schermata di accesso o da Impostazioni → Generale e si applica subito a tutta l'interfaccia (etichette, tray, messaggi di errore).

![Pagina Unità](screenshots/it-drive.png)

### 5.1 Tray (barra delle applicazioni)

Chiudendo la finestra, per impostazione predefinita l'app **continua a funzionare nel tray** e l'unità resta montata. Dal menu del tray puoi:

- **Apri Siderale Drive**;
- **Apri unità** (apre `S:` in Esplora file);
- **Monta unità** / **Smonta unità**;
- **Esci** (chiude davvero l'app e smonta l'unità): è disponibile **sempre**, anche prima dell'accesso o a unità smontata.

Se preferisci che la chiusura chiuda l'app, disattiva **Riduci nella barra delle applicazioni** in Impostazioni → Generale.

### 5.2 Avvio con Windows e uscita

In Impostazioni → Generale puoi attivare **Avvio con Windows**. Con **Monta all'avvio** attivo (Impostazioni → Unità e cache), dopo l'accesso l'unità viene montata automaticamente.

Per chiudere l'app in ogni momento usa **Esci** dal menu del tray oppure, dopo l'accesso, **Impostazioni → Zona pericolosa → Esci da Siderale Drive** (viene chiesta conferma; se l'unità è montata viene smontata e i trasferimenti in corso vengono messi in pausa).

## 6. Montare l'unità

1. Assicurati di essere connesso a Telegram (barra di stato: **Connesso**).
2. Se WinFsp non è installato, installalo come spiegato al punto 3.4.
3. Vai nella pagina **Unità** e premi **Monta**.
4. Attendi qualche secondo: il pulsante diventa **Smonta** e in Esplora file compare l'unità.
5. Premi **Apri in Esplora file** per aprire la lettera.

Per **smontare**, premi **Smonta** (o usa il menu del tray). I trasferimenti in corso vengono messi in pausa e l'unità sparisce da Esplora file fino al montaggio successivo.

Se la lettera scelta è già occupata, il montaggio non riesce: scegli un'altra lettera in Impostazioni → Unità e cache (da `E:` a `Z:`).

## 7. Lavorare con i file

Una volta montata l'unità, usa Esplora file come sempre.

### 7.1 Copiare file nell'unità

1. Copia o trascina i file nell'unità `S:` (o in una sua cartella).
2. La copia locale è immediata; il caricamento su Telegram parte quando il file viene chiuso.
3. Controlla l'avanzamento nella pagina **Trasferimenti**. Se chiudi l'app prima della fine, il caricamento riprende al successivo avvio (le parti già inviate non vengono rimandate).

Dalla 1.0.2 (confermato nella 1.1.0) la pagina **Unità** ha un elenco in tempo reale che si aggiorna da solo: un file copiato compare nell'elenco dopo circa 5,4 secondi (è il tempo del write-back/upload di rclone), una cancellazione sparisce dopo circa 0,33 secondi. Il pulsante **Aggiorna** resta disponibile.

**Spazio richiesto:** finché il file non è caricato, i dati restano nella cartella di staging sul disco locale. Per file molto grandi servono spazio libero e tempo. Se il disco è pieno compare `E_DISK_FULL`.

### 7.2 Aprire e visualizzare i file

- Doppio clic: il file viene scaricato (se necessario) e aperto con il programma associato.
- Le **anteprime** nel riquadro di Esplora file sono generate da Windows leggendo il file. Dalla 1.0.2 le letture a intervalli Telegram sono corrette (offset a 4096 byte, limiti potenza di due, confine 1 MiB) e i file non cifrati vengono letti solo per i byte necessari: a freddo le anteprime misurate sono state JPG 74 ms, PNG 6 ms, MP4 8 ms. Windows può metterle in cache tra una prova e l'altra; i numeri possono variare. Il PDF non ha un provider di anteprime Windows su questo PC (errore `0x8004B200`).
- Lo **streaming/seek** dei video non cifrati è veloce anche a freddo (misurato con VLC su un MP4 720p di 5,5 minuti: avvio/seek 0 s ≈5,9 s, seek 150 s ≈7,4 s, seek 320 s ≈6,3 s, incluso l'avvio di VLC e la prima richiesta di intervallo). Sul PC di prova non era installato un lettore predefinito (solo VLC/ffmpeg), quindi altri lettori/reti possono comportarsi diversamente.
- I file **cifrati** si aprono solo da Siderale Drive, non dall'app Telegram, e vengono letti come parti intere (AES-GCM autentica tutto il payload): il seek su video cifrato è più lento.

### 7.3 Rinominare, spostare, copiare

Da Esplora file: seleziona, poi `F2` per rinominare, trascina per spostare, `Ctrl+C`/`Ctrl+V` per copiare. Le modifiche vengono registrate nell'indice e propagate agli altri PC.

### 7.4 Eliminare (dalla 1.1.0)

- Dalla pagina **Unità**: seleziona il file o la cartella e usa **Elimina** nella riga, nel menu della riga o nel pannello **Dettagli**; con la selezione multipla (`Ctrl`/`Shift`) puoi eliminare più elementi in una volta.
- Da **Esplora file**: seleziona e premi `Canc`; l'operazione passa dallo stesso flusso completo.
- Dalla pagina **Trasferimenti**: la colonna **Azioni** ha **Elimina** per i trasferimenti completati, in corso e in coda (vedi punto 8).
- **Conferma**: una finestra mostra il nome del file (o il numero di elementi selezionati) e la dimensione, e ricorda che l'eliminazione è **definitiva**. Puoi annullare.
- **Cosa succede**: il file esce subito dall'indice (sparisce dall'unità) e i messaggi Telegram che lo compongono vengono eliminati. Vengono puliti anche la cache di lettura, lo staging e la cronologia dei trasferimenti del file.
- **Se Telegram non è raggiungibile** o risponde con un flood-wait, l'eliminazione resta **in sospeso**: compare un banner con il numero di eliminazioni in sospeso e l'ultimo errore, e l'app riprova da sola (anche dopo un riavvio) finché non riesce. Nel frattempo il file resta nascosto dall'unità.
- **Non c'è un cestino**: se ti serve una copia, copiala prima altrove. Le cartelle vengono eliminate con tutto il loro contenuto, come quando elimini una cartella in Windows.
- **Privacy:** agli altri PC l'eliminazione arriva tramite «tombe» **anonime** (senza nome, dimensione o hash), ripulite da sole dopo 7 giorni.
- **Limiti onesti:** Telegram esegue la cancellazione vera in modo asincrono e può rallentarla con i flood-wait, quindi lo stato «in sospeso» per un po' è normale; con eliminazioni molto grandi il disco SSD locale viene usato per cache/staging e i tentativi possono continuare a scrivere per un po'. La sovrascrittura sicura dei file locali in staging è **best-effort** su SSD/NTFS (non è garantita al 100%: la difesa reale per i file archiviati è la cifratura) e la conservazione dei dati eliminati sui server Telegram è decisa da Telegram e non può essere verificata dall'app. Eliminare un file non elimina il canale.

### 7.5 Dettagli e integrità

Nella pagina **Unità**, selezionando un file, il pannello di destra mostra percorso, dimensione, date, numero di parti, SHA-256 e se il file è cifrato. Il SHA-256 permette di confrontare l'integrità del file con una copia locale.

## 8. Trasferimenti

La pagina **Trasferimenti** mostra caricamenti e download con filtri (**Tutti**, **In corso**, **In coda**, **Completati**, **Errori**).

Per ogni trasferimento puoi:

- **mettere in pausa** e **riprendere**;
- **annullare** (con conferma);
- **riprovare** se è fallito;
- **eliminare** (1.1.0) con l'azione **Elimina** nella colonna **Azioni**: per un trasferimento **completato** elimina il file da Telegram e lo toglie dallo storico; per uno **in corso o in coda** l'azione diventa **Annulla ed elimina** e interrompe il trasferimento, eliminando le parti già caricate e la voce dallo storico. La conferma mostra nome e dimensione e ricorda che l'operazione è definitiva;
- vedere dimensione, avanzamento, velocità, tempo stimato, parti inviate e codice errore.

**Pulisci completati** rimuove dall'elenco i trasferimenti conclusi. La cronologia e il registro locale si possono cancellare del tutto da **Impostazioni → Sicurezza → Cancella registro e cronologia** (punto 11.4). I limiti di concorrenza e la velocità massima si regolano in Impostazioni → Prestazioni.

![Pagina Trasferimenti](screenshots/it-transfers.png)

## 9. Sincronizzazione

La pagina **Sincronizzazione** serve a **indicizzare in sola lettura** i tuoi contenuti Telegram:

1. in Impostazioni → Sincronizzazione attiva la sincronizzazione, oppure seleziona i canali nella pagina (la selezione attiva la sincronizzazione);
2. scegli i canali da considerare (inclusi i Messaggi salvati);
3. premi **Rianalizza**.

L'app legge solo i metadati dei media (foto, video, documenti, audio) e mostra statistiche per tipo. **Non** modifica, non elimina e non ricarica nulla su Telegram: gli originali restano dove sono. Non cancellare i canali di origine, altrimenti perdi quei dati.

La sincronizzazione è uno strumento di consultazione: per archiviare file nell'unità si usa la lettera montata.

**Cerca modifiche ora (dalla 1.0.2).** Nella pagina Sincronizzazione trovi anche il pulsante **Cerca modifiche ora**: serve ad allineare subito l'indice con gli altri PC. Scarica la generazione remota più recente, la unisce alle modifiche locali, invia quelle in sospeso e riporta la generazione. È diverso da **Rianalizza** (che rilegge i media Telegram in sola lettura): usalo quando un altro PC ha aggiunto o modificato file e non vuoi aspettare il polling di circa un minuto. Se sei offline, l'azione mostra un avviso senza crash e non modifica nulla. È stato verificato dal vivo su una sessione reale (toast e generazione riportati).

![Pagina Sincronizzazione](screenshots/it-sync.png)

## 10. Cifratura

### 10.1 A cosa serve

La cifratura protegge il **contenuto** dei file: vengono cifrati sul tuo PC con AES-256-GCM prima di essere inviati a Telegram. Senza la passphrase (o la chiave di recupero), il contenuto è illeggibile anche per chi ottiene i messaggi.

### 10.2 Vantaggi

- Telegram non può leggere il contenuto dei file.
- Chi ottiene l'accesso al canale vede solo messaggi opachi.
- La chiave non viene mai salvata sul disco insieme ai file.
- **Trasferimenti cifrati più veloci (1.0.2):** l'implementazione AES/IGE/CTR MIT usata dal trasporto Telegram è stata ottimizzata (circa 40× su IGE); formato, chiavi e sicurezza non cambiano. Dettagli tecnici in [aes-ige.md](aes-ige.md).

### 10.3 Rischi (leggere con attenzione)

- **Se perdi la passphrase e la chiave di recupero, i file non sono recuperabili.** Non esiste alcun sistema di reset, recupero o backdoor.
- I file cifrati **non sono apribili dall'app Telegram**: vedrai solo messaggi illeggibili. Servono Siderale Drive e la passphrase.
- La cifratura vale per i file caricati **mentre è attiva**. I file non cifrati già presenti restano non cifrati.
- La disattivazione è rifiutata finché esistono file cifrati, per non renderti impossibile leggerli.

### 10.4 Attivare la cifratura

1. Vai in **Impostazioni → Sicurezza** (oppure scegli l'opzione durante l'introduzione iniziale).
2. Premi **Attiva cifratura**.
3. Scegli una passphrase di almeno 8 caratteri e ripetila per conferma; l'indicatore mostra la robustezza.
4. Conferma. L'app mostra l'impronta della chiave.
5. **Esporta subito la chiave di recupero** (punto 10.5): scegli tu dove salvarla, meglio su una chiavetta USB tenuta offline, lontano dal PC. È l'unico modo per recuperare i file se dimentichi la passphrase.

### 10.5 Chiave di recupero

**Impostazioni → Sicurezza → Esporta chiave di recupero** apre la finestra di salvataggio di Windows e salva il file `SideraleDrive-RecoveryKey.json` **dove decidi tu**, per esempio su una chiavetta USB. Nella 1.1.0 l'esportazione funziona dall'app **sbloccata senza reinserire la passphrase** (la chiave è in memoria); se il caveau è bloccato, l'app chiede prima la passphrase (anche all'avvio). Il file contiene il materiale della chiave in chiaro: l'app ti avvisa che va conservato **offline**, trattalo come una password, non inviarlo per email e non lasciarlo sul PC che vuoi proteggere. Se nella cartella dati resta un vecchio file della chiave di recupero, l'app lo segnala e propone di rimuoverlo.

Se cambi PC, per leggere i file cifrati serve lo stesso caveau: recupera l'accesso con la passphrase o importa la chiave di recupero sul nuovo PC.

### 10.6 Disattivare (quando possibile)

Se non ci sono file cifrati, puoi disattivare la cifratura da **Impostazioni → Sicurezza → Disattiva cifratura** inserendo la passphrase. Se ci sono file cifrati, l'operazione viene rifiutata: i file resterebbero illeggibili.

![Pagina Sicurezza/Impostazioni](screenshots/it-settings.png)

## 11. Impostazioni

### 11.1 Generale

- **Lingua**: Automatico / Italiano / English.
- **Avvio con Windows**: avvia l'app all'accesso a Windows.
- **Riduci nella barra delle applicazioni**: chiudendo la finestra l'app resta attiva nel tray.
- **Riduci animazioni**: interfaccia più statica.
- **Nome dispositivo**: è il nome che l'app usa per la propria sessione Telegram (compare tra i dispositivi/sessioni attive). Usa un nome riconoscibile; modificandolo l'app riavvia il client Telegram mantenendo la sessione salvata.

### 11.2 Unità e cache

- **Lettera unità**: da `E:` a `Z:` (predefinita `S:`). Se l'unità è montata, la nuova lettera vale dal montaggio successivo.
- **Monta all'avvio**: montaggio automatico dopo l'accesso.
- **Nome canale di archiviazione**: titolo del canale Telegram dedicato (predefinito `Siderale Drive`); viene creato se non esiste.
- **Canali come cartelle di primo livello**: crea e usa un canale dedicato per ogni cartella principale.
- **Capacità archivio**: mostra sempre **Illimitato**. Telegram non dichiara una quota totale, quindi l'app non ne inventa una; le regole di uso responsabile restano valide.
- **Dimensione massima cache**: spazio locale per i file letti di recente (predefinito 8 GiB; valori più alti riducono i download ripetuti).
- **Dimensione massima staging**: spazio locale per i caricamenti in attesa (predefinito 24 GiB).

### 11.3 Prestazioni

- **Caricamenti simultanei**: da 1 a 2 file caricati in parallelo (le parti di uno stesso file restano sequenziali).
- **Download simultanei**: da 1 a 4 download di parti in parallelo.
- **Limite di velocità**: 0 = illimitato, oppure un valore in KiB/s applicato ai **caricamenti**.
- **Promemoria spazio usato**: non è un limite; ricevi un avviso quando lo spazio usato supera questa soglia (predefinita 50 GB).

Tutte queste impostazioni hanno effetto immediato, senza riavviare l'app. Valori più alti possono saturare la connessione o consumare più banda; per un uso personale moderato i valori predefiniti sono prudenti.

### 11.4 Sicurezza

- Stato della cifratura, attivazione/disattivazione, impronta della chiave.
- **Esporta chiave di recupero**: apre la finestra di salvataggio e salva il file dove scegli, con avviso di conservazione offline (vedi punto 10.5).
- **Cancella registro e cronologia** (1.1.0): con conferma elimina il registro locale **e la cronologia dei trasferimenti conclusi**; i trasferimenti attivi e le eliminazioni in sospeso restano. Il registro è anonimo (niente nomi di file o percorsi); se ti serve per una segnalazione, esportalo prima.

### 11.5 Sincronizzazione

Attiva/disattiva l'indicizzazione e gestisce i canali selezionati (vedi punto 9).

### 11.6 Avanzate

- **Credenziali API di Telegram**: mostra l'origine (incluse nella build / personali / nessuna) e permette di inserire o rimuovere un `api_id` e un `api_hash` personali. Le credenziali personali hanno priorità.
- **Cartelle dati**: apre la cartella dati o dei registri.
- **Ripristina impostazioni**: riporta le impostazioni ai valori predefiniti (file e trasferimenti non vengono toccati).
- **Dispositivo**: versione e percorsi tecnici.
- **Zona pericolosa**:
  - **Esci dall'account** (con conferma): smonta `S:`, scollega l'archivio, tenta il logout lato server, cancella la sessione locale e torna alla schermata di accesso/QR. **Credenziali API, indice e impostazioni restano salvati**; per rientrare serve un nuovo QR. Usalo per rimuovere una sessione (ad esempio su un secondo PC).
  - **Esci da Siderale Drive** (con conferma): chiude l'app; se l'unità è montata viene smontata e i trasferimenti in corso messi in pausa.

### 11.7 Registro e Informazioni

Il **Registro** mostra le attività dell'app con ricerca, filtri per livello ed esportazione. Le informazioni sensibili (numeri di telefono, hash, token, passphrase) vengono oscurate automaticamente; anche i comandi falliti vengono registrati. Dalla pagina **Informazioni** puoi aprire i manuali, la licenza, le licenze di terze parti, la sicurezza e le cartelle dati: i documenti sono inclusi nell'installazione, dentro `resources/docs`.

![Pagina Registro](screenshots/it-logs.png)

![Pagina Informazioni](screenshots/it-about.png)

## 12. Più PC

Puoi usare lo stesso account Telegram su più computer:

1. installa Siderale Drive sul secondo PC e accedi con lo stesso account;
2. attendi la lettura dell'indice dal canale (circa un minuto);
3. le modifiche fatte su un PC compaiono sugli altri con lo stesso ritardo (polling dell'indice ogni minuto);
4. se non vuoi aspettare, apri **Sincronizzazione → Cerca modifiche ora** sul PC che deve ricevere le modifiche: l'azione scarica e unisce subito la generazione remota più recente e invia le modifiche locali in sospeso;
5. le **eliminazioni** si propagano tramite «tombe» anonime: un file eliminato su un PC sparisce anche sugli altri dopo la sincronizzazione e viene eliminato da Telegram.

Esiste una procedura guidata passo-passo per provare il portable 1.1.0 su un secondo PC (Surface): [PROVA_DUE_PC.md](PROVA_DUE_PC.md).

Regole importanti:

- **stesso account** su tutti i PC;
- per i file cifrati, **stesso caveau**: stessa passphrase o chiave di recupero importata;
- se due PC creano nello stesso momento file con lo **stesso nome** nella stessa cartella, entrambe le copie vengono conservate: una viene rinominata con `(conflitto AAAA-MM-GG)`. Non viene mai cancellato nulla automaticamente;
- evita di modificare lo stesso file da due PC contemporaneamente: l'unità è pensata per un PC alla volta (un solo scrittore).

**Nota onesta:** la prova reale su un secondo PC **non è stata eseguita** (consenso assente al momento del collaudo): la procedura è pronta ma non è un verbale di collaudo.

## 13. Spazio e avvisi

- La pagina Unità mostra lo **spazio usato**, il numero di file e cartelle, l'etichetta **Illimitato** e un **promemoria** di uso responsabile. Non c'è una barra di capacità né una percentuale: Telegram non dichiara una quota totale, quindi l'app non ne inventa una.
- L'**avviso a 50 GB** (configurabile in Impostazioni → Prestazioni) è un **promemoria di uso responsabile**, non un limite. Serve a ricordarti che stai usando l'account in modo intensivo.
- **La capacità illimitata mostrata non significa tolleranza illimitata da parte di Telegram**: l'account può comunque essere limitato o ristretto se usato in modo anomalo. Mantieni un uso personale e moderato.
- Telegram limita la dimensione di **ogni singolo messaggio**: 2 GB con account base, 4 GB con Premium. L'app divide automaticamente i file più grandi in parti da 16 MiB.
- Per il funzionamento servono anche spazio su disco locale per cache e staging: tienine conto se lavori con file molto grandi.

## 14. Dati locali e privacy

### 14.1 Dove sono i dati

Versione installata: `%APPDATA%\Siderale Drive` (in genere `C:\Users\<nome>\AppData\Roaming\Siderale Drive`). Contiene:

| File/cartella | Contenuto |
| --- | --- |
| `settings.json` | impostazioni |
| `session.bin` | sessione Telegram, cifrata con DPAPI; **mai in chiaro** (se DPAPI non è disponibile la sessione non viene salvata) |
| `credentials.bin` | eventuali credenziali API personali, cifrate con DPAPI |
| `vault.json` | descrittore del caveau di cifratura (sale, verifica, impronta; **non** la chiave) |
| `index\index.json` | indice di cartelle e file |
| `cache\` | cache di lettura |
| `staging\` | file in attesa di caricamento |
| `transfers.json` | coda dei trasferimenti |
| `sync-state.json`, `onboarding.json` | stato sincronizzazione e introduzione |
| `logs\` | registri giornalieri, con dati sensibili oscurati |
| `mount\` | configurazione temporanea di rclone, log e cache VFS |
| `SideraleDrive-RecoveryKey.json` (o il percorso che scegli) | **solo se esportata**: chiave di recupero in chiaro. Dalla 1.1.0 puoi salvarla fuori dal PC (ad esempio su USB); se una copia resta nella cartella dati, l'app la segnala e propone di rimuoverla |

Versione portable: gli stessi file in `SideraleDriveData` accanto all'eseguibile. Nulla viene scritto nella cartella del repository o del programma.

### 14.2 Privacy

- Nessuna telemetria, nessuna statistica, nessun server del progetto.
- Le uniche connessioni sono verso l'API di Telegram; il montaggio usa un indirizzo locale (`127.0.0.1`) che non esce dal PC.
- I collegamenti esterni si aprono solo se cliccati da te e solo verso gli host autorizzati della documentazione Telegram (`my.telegram.org`, `core.telegram.org`, `telegram.org`); gli altri URL vengono bloccati e registrati in forma oscurata.
- La sessione è solo DPAPI e nella build di produzione **non ha fallback in chiaro**: non viene mai scritta in chiaro. L'eventuale vecchio file di sessione in chiaro viene eliminato e ignorato.
- Il numero di telefono completo non viene mai mostrato nell'interfaccia o nei log: solo una versione mascherata.
- **Registro anonimo (1.1.0):** i log non contengono nomi di file o percorsi (solo operazione, codice errore, stato e durata); i vecchi log vengono eliminati al primo avvio della 1.1.0. I log restano in locale e possono essere esportati o cancellati.
- **Tombe anonime (1.1.0):** le tracce delle eliminazioni nell'indice non contengono nome, dimensione o hash del file e vengono ripulite dopo 7 giorni.
- **Cache, staging e cronologia:** l'eliminazione di un file pulisce anche cache di lettura, staging e cronologia dei trasferimenti; registro e cronologia si possono cancellare del tutto da Impostazioni → Sicurezza → **Cancella registro e cronologia**.
- La cartella dei test non è inclusa nell'installer/portable: il codice di test non fa parte dell'app distribuita.

Per il dettaglio tecnico vedi [SECURITY.md](../SECURITY.md).

## 15. Problemi comuni e codici errore

Ogni comando fallito viene **registrato nel Registro** e mostrato con un messaggio tradotto e un **suggerimento pratico**. La tabella riporta i codici più comuni e cosa fare.

| Codice | Significato | Cosa fare |
| --- | --- | --- |
| `E_NO_API_KEY` | mancano `api_id`/`api_hash` | nella schermata di accesso usa **Inserisci credenziali API** (oppure Impostazioni → Avanzate dopo l'accesso) |
| `E_NETWORK` | rete o Telegram non raggiungibile | controlla la connessione, firewall, VPN/proxy; l'app riprova da sola |
| `E_TIMEOUT` | la richiesta ha impiegato troppo tempo | riprova; se continua, controlla la connessione |
| `E_FLOOD_WAIT` | troppi tentativi o troppe richieste | attendi il tempo indicato (anche molti minuti) e riprova con calma |
| `E_NOT_AUTHENTICATED` | nessuna sessione Telegram attiva | accedi con il tuo account e riprova |
| `E_SESSION_EXPIRED` | sessione revocata o scaduta | accedi di nuovo |
| `E_PHONE_INVALID`, `E_CODE_INVALID`, `E_CODE_EXPIRED`, `E_PASSWORD_INVALID` | dati di accesso errati o scaduti | ricontrolla; per il codice scaduto richiedine uno nuovo |
| `E_DRIVER_MISSING` | WinFsp non installato | apri Unità e premi **Installa componente** (punto 3.4) |
| `E_VAULT_LOCKED` | cifratura attiva ma caveau bloccato | sblocca la cifratura con la passphrase (Impostazioni → Sicurezza) prima di montare o trasferire |
| `E_PASSPHRASE_WRONG` | passphrase errata | riprova; se l'hai dimenticata usa la chiave di recupero |
| `E_LETTER_IN_USE` / `E_INVALID_LETTER` | lettera di unità occupata o non valida | scegli un'altra lettera (da `E:` a `Z:`) in Impostazioni → Unità e cache |
| `E_RCLONE_NOT_FOUND` / `E_RCLONE_START_FAILED` | il componente rclone manca o non parte | reinstalla l'app; chiudi altre istanze, controlla l'antivirus e riprova |
| `E_MOUNT_LOST` | l'unità è stata smontata inaspettatamente | smonta e monta di nuovo dalla pagina Unità |
| `E_NOT_READY` | il servizio non è ancora pronto | attendi qualche secondo e riprova |
| `E_CHANNEL_NOT_FOUND` | canale Telegram non trovato | riseleziona i canali dalla pagina Sincronizzazione |
| `E_STAGING_MISSING` | il file in attesa non è più sul disco | il trasferimento viene marcato fallito: ricopia il file |
| `E_DISK_FULL` | spazio locale insufficiente | libera spazio (cache/staging) o riduci le dimensioni in Impostazioni |
| `E_DRIVE_UNMOUNTED` | l'unità non è montata | monta l'unità dalla pagina Unità |
| `E_ENCRYPTED_FILES_EXIST` | tentativo di disattivare la cifratura con file cifrati presenti | non è possibile: i file restano cifrati |
| `E_PERMISSION` / `E_INVALID_ARGUMENT` | permesso negato o dati non validi | controlla i campi o i permessi di Windows e riprova |
| `E_UNKNOWN` | errore non classificato | riprova; se persiste esporta il Registro e allega il file a una segnalazione |

Suggerimenti generali:

1. riprova dopo qualche secondo;
2. smonta e rimonta l'unità;
3. chiudi e riapri l'app;
4. controlla il **Registro** e, se serve, esportalo;
5. verifica che antivirus/firewall non blocchino `rclone.exe` o le connessioni dell'app.

**Nota sul collaudo (1.1.0):** test automatici finali **162/162 unit/integration** (inclusi 18 test su eliminazione/privacy, sessione/caveau, recupero e cablaggio UI) e **105/105 mount/WebDAV**; e2e su istanza `--local-test` per eliminazione/privacy **22/22** (`artifacts/e2e-110.json`). **Eliminazione reale: provata dal proprietario** su account Telegram reale: **3 MB caricati** (3 file da 1 MB) e **tutti eliminati** (uno da Unità, uno da Trasferimenti, uno da Esplora file); canale da 1 a 4 messaggi dopo l'upload e a 2 dopo l'eliminazione, indice finale `active=0`, **19 tombe anonime**, staging pulito, storico e registro senza nomi; sessione attiva, `S:` montata e vuota; nessun logout/login. Totale caricato nella release: 3 MB (limite 50 MB rispettato). **Cifratura e caveau: verificati solo su istanza isolata `--local-test`** con storage mock (5/5), non sull'account reale. **Prova reale su secondo PC: non eseguita** (consenso assente; [PROVA_DUE_PC.md](PROVA_DUE_PC.md) è una guida). **Test DC ufficiale di Telegram: bloccato** al passaggio di accesso: `auth.sendCode` riesce, l'accesso con i numeri riservati restituisce `PHONE_CODE_INVALID`; unica fonte ufficiale consultata <https://core.telegram.org/api/auth#test-accounts> (numeri `99966XYYYY`, codice `XXXXX`, X in 1..3). Se trovi un problema, conserva il Registro: è lo strumento più utile per capire cosa è successo.

## 16. Disinstallazione

### 16.1 Versione installer

1. Apri **Impostazioni → App → App installate** (o **Pannello di controllo → Programmi e funzionalità**).
2. Seleziona **Siderale Drive** e scegli **Disinstalla**.
3. L'installer chiede: **«Vuoi conservare i dati locali di Siderale Drive (indice, cache, registro e caricamenti in sospeso)?»**
   - **Sì**: l'app viene rimossa, i dati restano in `%APPDATA%\Siderale Drive` per una futura reinstallazione.
   - **No**: vengono eliminati anche i dati locali in `%APPDATA%\Siderale Drive`.
4. La disinstallazione **non** cancella i file che hai archiviato su Telegram: restano nel canale finché non li elimini tu (da Siderale Drive o da Telegram).

### 16.2 Versione portable

Elimina l'eseguibile e la cartella `SideraleDriveData`. Se vuoi conservare i dati, sposta prima la cartella.

### 16.3 Prima di disinstallare

- Smonta l'unità e assicurati che non ci siano trasferimenti in corso.
- Se hai usato la cifratura, assicurati di avere la passphrase o la chiave di recupero: senza, i file cifrati su Telegram restano illeggibili anche dopo la reinstallazione.
- Se vuoi rimuovere anche i dati da Telegram, elimina i file dall'unità (o i canali dall'app Telegram) **prima** di disinstallare l'app.

## 17. Uso responsabile

> **Siderale Drive è un progetto personale e sperimentale. Usalo con moderazione e a tuo rischio.**
>
> - **Non è un servizio di backup.** Conserva copie dei file importanti anche altrove.
> - Telegram può limitare o sospendere gli account che usano l'API in modo intensivo o anomalo.
> - La capacità illimitata mostrata non significa tolleranza illimitata da parte di Telegram: mantieni un uso personale e moderato.
> - Senza cifratura, i file sono tecnicamente accessibili ai server Telegram.
> - Con la cifratura, perdere passphrase e chiave di recupero significa perdere i file.
> - Il software è fornito senza garanzie di alcun tipo.
> - Non è affiliato a Telegram: usa l'API ufficiale ed è un progetto indipendente.
>
> Testo completo: [USO_RESPONSABILE.md](USO_RESPONSABILE.md).

## 18. Domande frequenti

**Devo pagare qualcosa?**
No. Il programma è gratuito e open source (codice MIT); usi il tuo account e il tuo spazio Telegram.

**Perché non vedo più “2 TB” o “Limite Premium”?**
Perché Telegram non dichiara una quota totale di archiviazione: mostrare un tetto o una percentuale sarebbe stato inventato. Ora l'interfaccia mostra **spazio usato** e **Illimitato**; l'avviso a 50 GB è solo un promemoria di uso responsabile, configurabile. La capacità illimitata non significa però che Telegram tolleri un uso illimitato: l'account può comunque essere limitato.

**Le impostazioni di velocità e concorrenza funzionano?**
Sì, dalla 1.0.1: caricamenti simultanei (1–2), download simultanei (1–4) e limite di velocità dei caricamenti (KB/s, 0 = illimitato) vengono applicati subito; il nome dispositivo è usato per la sessione Telegram.

**Perché un file copiato non compare subito nella pagina Unità?**
La pagina si aggiorna da sola dagli eventi dell'app, ma il file esiste su Telegram solo dopo il write-back/upload di rclone: nelle misure finali 1.0.2 la riga compare dopo 5,4 secondi e una cancellazione sparisce dopo 0,33 secondi. Puoi sempre usare **Aggiorna** o attendere.

**Che cosa fa «Cerca modifiche ora»?**
Allinea subito l'indice con gli altri PC: scarica la generazione remota più recente, la unisce alle modifiche locali, invia quelle in sospeso e riporta la generazione. È diverso da «Rianalizza» (che rilegge i media Telegram) e funziona anche offline mostrando un avviso.

**Perché anteprime e streaming sono veloci?**
Dalla 1.0.2 le richieste di intervallo a Telegram rispettano le regole dell'API (offset a 4096, limiti potenza di due, nessun attraversamento del confine di 1 MiB) e i file non cifrati vengono letti solo per i byte necessari, senza scaricare un'intera parte da 16 MiB. Le misure a freddo sono: JPG 74 ms, PNG 6 ms, MP4 8 ms; VLC su un video 720p di 5,5 minuti: avvio/seek 0 s ≈5,9 s, seek 150 s ≈7,4 s, seek 320 s ≈6,3 s. Windows può mettere in cache le anteprime e il PC di prova non aveva un lettore predefinito (solo VLC/ffmpeg): i numeri possono variare.

**I trasferimenti cifrati sono più veloci?**
Sì: lo shim AES/IGE/MTProto è circa 40× più veloce su IGE, ma formato dei file, chiavi e sicurezza non cambiano.

**Il Test DC di Telegram funziona per i test?**
No, al momento è bloccato lato Telegram: i server di test accettano la connessione e `auth.sendCode`, ma l'accesso con i numeri riservati restituisce `PHONE_CODE_INVALID`. L'unica fonte ufficiale consultata è <https://core.telegram.org/api/auth#test-accounts>; per sbloccare serve un account di test pre-registrato o credenziali di test dal pannello my.telegram.org. L'harness è pronto.

**I miei file sono al sicuro?**
Dipende da cosa intendi. La sessione è cifrata con DPAPI e non viene mai salvata in chiaro (nella build di produzione non esiste un fallback in chiaro); i log sono anonimi e oscurati; i link esterni sono autorizzati solo verso la documentazione Telegram; la cifratura dei file è opzionale. Leggi [SECURITY.md](../SECURITY.md) per il modello di minaccia completo. Non è un backup: tieni copie altrove.

**Telegram può leggere i miei file?**
Senza cifratura sì: sono normali documenti. Con la cifratura il contenuto è cifrato sul tuo PC e illeggibile senza la tua chiave.

**Se la build non ha la chiave API posso usarla lo stesso?**
Sì: nella schermata di accesso premi **Inserisci credenziali API**, inserisci `api_id` e `api_hash` creati su my.telegram.org e salva; poi rigenera il codice QR. Non serve ricompilare l'app.

**Ho dimenticato la passphrase: posso recuperare i file?**
Solo con la chiave di recupero esportata. Senza entrambe, i file cifrati sono persi. Non esiste un recupero lato server.

**Dove salvo la chiave di recupero?**
Scegli tu il percorso dalla finestra di salvataggio: è consigliata una chiavetta USB o un supporto tenuto offline, fuori dal PC. Nella 1.1.0 l'app avvisa che il file va conservato offline e segnala l'eventuale vecchia copia rimasta nella cartella dati.

**Cosa succede se perdo il PC o si rompe?**
Se hai la passphrase o la chiave di recupero, puoi reinstallare Siderale Drive su un altro PC, accedere con lo stesso account e rileggere i file dal canale. Senza, i file cifrati restano illeggibili.

**Posso usarlo su più PC?**
Sì, con lo stesso account. Per i file cifrati serve lo stesso caveau/chiave di recupero. Evita modifiche contemporanee allo stesso file. La prova reale su un secondo PC **non è stata eseguita** (consenso assente): la procedura è in [PROVA_DUE_PC.md](PROVA_DUE_PC.md).

**Come aggiorno dalla 1.0.0, 1.0.1 o 1.0.2?**
Chiudi l'app, esegui l'installer della 1.1.0 sopra la versione esistente (o sostituisci l'eseguibile portable) e riapri: i dati in `%APPDATA%\Siderale Drive` (o in `SideraleDriveData`) vengono conservati; i log vengono eliminati al primo avvio (il nuovo formato è anonimo). Vedi [INSTALL_GUIDE.md](INSTALL_GUIDE.md).

**Come chiudo davvero l'app?**
Dal menu del tray scegli **Esci**, oppure da Impostazioni → Zona pericolosa → **Esci da Siderale Drive**. Chiudere la finestra con la X di solito riduce l'app nel tray (puoi cambiarlo in Impostazioni → Generale).

**Come esco dall'account o rimuovo la sessione da un altro PC?**
Vai in **Impostazioni → Account → Esci dall'account Telegram (o il menu account in basso a sinistra)** e conferma. L'app smonta `S:`, scollega l'archivio, tenta il logout lato server, cancella la sessione locale e torna alla schermata di accesso/QR; credenziali API, indice e impostazioni restano salvati. Per rientrare serve un nuovo codice QR. «Esci da Siderale Drive» invece chiude solo l'app e non revoca la sessione.

**Funziona senza WinFsp?**
L'app funziona, ma senza WinFsp non c'è la lettera di unità. Puoi comunque usare elenco file, trasferimenti e sincronizzazione.

**Perché Windows SmartScreen mi avvisa?**
Perché gli eseguibili non sono firmati digitalmente. Verifica l'hash e scegli «Ulteriori informazioni → Esegui comunque» solo se il file viene dalla release ufficiale.

**Perché l'unità non compare in Esplora file?**
Controlla: WinFsp installato, unità montata, lettera libera, app connessa a Telegram. Vedi la tabella dei codici errore al punto 15.

**Posso usare lettere diverse da S:?**
Sì, da `E:` a `Z:`, in Impostazioni → Unità e cache.

**Cosa succede se elimino un file dall'unità?**
Dalla 1.1.0 l'eliminazione è un'azione completa: dalla riga, dal menu, dal pannello dettagli, dalla selezione multipla o da Esplora file (`Canc`), con una conferma che mostra nome/numero/dimensione e avverte che è definitiva. Il file esce subito dall'indice e i suoi messaggi Telegram vengono eliminati; vengono puliti anche cache, staging e cronologia. Non c'è un cestino: l'operazione è definitiva.

**Perché un'eliminazione resta «in sospeso»?**
Succede se Telegram non è raggiungibile o risponde con un flood-wait: il file sparisce subito dall'unità, l'app mostra il numero di eliminazioni in sospeso e l'ultimo errore e ritenta da sola, anche dopo un riavvio, finché non riesce. Non devi fare nulla; se persiste, controlla la connessione e il Registro.

**Posso usare Siderale Drive su Mac o Linux?**
No, è solo per Windows 10/11 x64 (WinFsp è un componente Windows).

**Come disinstallo e cancello tutto?**
Vedi punto 16. I file su Telegram restano finché non li elimini tu.

**Ho trovato un bug: come lo segnalo?**
Conserva il Registro (pagina Registro → Esporta), annota i passaggi e il codice errore, e segui le indicazioni in [SECURITY.md](../SECURITY.md) per i problemi di sicurezza o il contatto del progetto per gli altri.

## 19. Glossario

| Termine | Significato |
| --- | --- |
| **MTProto** | Protocollo usato dal client Telegram per parlare con i server. |
| **api_id / api_hash** | Credenziali che identificano l'applicazione presso l'API di Telegram. |
| **DPAPI** | Protezione dati di Windows: cifra i file con la chiave dell'utente. |
| **WinFsp** | Driver open source per Windows che permette di creare unità virtuali. |
| **rclone** | Programma open source che monta servizi remoti (qui il server WebDAV locale). |
| **WebDAV** | Protocollo di file sharing usato internamente tra Siderale Drive e rclone. |
| **Chunk** | Parte di un file: qui un messaggio Telegram da 16 MiB. |
| **Staging** | Cartella locale dove il file resta finché non è stato caricato. |
| **Cache** | Copia locale dei file letti di recente, per riaprirli più in fretta. |
| **Indice** | Elenco di cartelle, file, dimensioni, date e SHA-256. |
| **Generazione** | Versione numerata dell'indice salvata nel canale per la sincronizzazione. |
| **Caveau** | La struttura che custodisce la verifica della passphrase e la chiave di cifratura. |
| **Chiave di recupero** | File esportabile che permette di rileggere i file cifrati senza passphrase. |
| **Illimitato** | Etichetta dell'interfaccia per lo spazio: Telegram non dichiara una quota totale. Non è una garanzia di capacità dell'account. |
| **Promemoria spazio** | Soglia (predefinita 50 GB) oltre la quale l'app avvisa: è un promemoria di uso responsabile, non un limite. |

---

**Documenti correlati:** [INSTALL_GUIDE.md](INSTALL_GUIDE.md) · [FAQ.md](FAQ.md) · [USO_RESPONSABILE.md](USO_RESPONSABILE.md) · [COME_E_STATO_COSTRUITO.md](COME_E_STATO_COSTRUITO.md) · [SECURITY.md](../SECURITY.md) · [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md) · [README](../README.it.md)
