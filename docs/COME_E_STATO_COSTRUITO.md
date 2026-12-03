# Come è stato costruito Siderale Drive

Storia del progetto, difetti trovati e corretti, architettura e decisioni.
Dalla 1.0.0 alla 1.1.0.

**Siderale Drive** — © 2026 Ismaele Ballarin · codice MIT, marchio riservato.
Questo documento è in italiano; i documenti tecnici collegati sono in italiano e
in inglese.

---

## 1. In breve

Siderale Drive è un progetto **personale, sperimentale e indipendente**: monta una
vera lettera di unità di Windows (`S:` per impostazione predefinita) e archivia i
file nei canali Telegram privati del proprietario, con indice locale, file grandi
divisi in parti da 16 MiB, cifratura opzionale lato client e un piano di
collaudo dichiarato con onestà.

È stato scritto da zero (**clean room**) partendo dalla documentazione pubblica
dell'API di Telegram e dalle librerie di terze parti, **senza copiare codice** da
altri progetti che montano Telegram come unità. Non è affiliato a Telegram.

Lo sviluppo è stato assistito da strumenti AI, con supervisione e responsabilità
finale dell'autore: **Claude** come supervisore tecnico (architettura, sicurezza,
documentazione) e **DeepSeek** per sviluppo, test e documentazione. Vedi
[AUTHORS](../AUTHORS) e [NOTICE](../NOTICE).

## 2. Cronologia delle versioni

| Versione | Data | Tema | Sintesi |
| --- | --- | --- | --- |
| **1.0.0** | 2026-12-01 | Primo prototipo | Unità `S:`, chunking 16 MiB, indice locale e nel canale, cifratura opzionale AES-256-GCM, login QR/telefono, montaggio WebDAV + rclone + WinFsp, installer/portable. Collaudo solo locale/mock: nessun account Telegram reale disponibile. |
| **1.0.1** | 2026-12-02 | Correzione dopo il primo collaudo reale | Archivio Telegram reale collegato all'unità, errori tradotti con suggerimento, sessione solo DPAPI, link esterni in allowlist, impostazioni applicate davvero, spazio onesto senza «2 TB» finti, rimozione della dipendenza AES GPL, documenti inclusi nell'installer. |
| **1.0.2** | 2026-12-02 | Prestazioni, streaming, usabilità | Shim AES/IGE/CTR MIT ~40× su IGE, lista dell'unità in tempo reale, «Cerca modifiche ora», correzione degli intervalli `getFile` (offset 4096, limiti potenza di due, confine 1 MiB), letture esatte per i file non cifrati, recupero del canale dopo un nuovo login, diagnosi WebDAV, logout dell'account, esportazione della chiave dall'app sbloccata, harness Test DC corretto. |
| **1.1.0** | 2026-12-03 | Completamento e privacy | Eliminazione definitiva completa (pagina Unità, Esplora file, dettagli, selezione multipla, Trasferimenti), conferme, stato «in sospeso» con retry persistente, pulizia locale, registro e «tombe» anonimi, «Cancella registro e cronologia», esportazione della chiave di recupero su percorso scelto con avviso offline, richiesta della passphrase all'avvio con caveau bloccato, build di produzione senza fallback di sessione in chiaro, documentazione e metadati di citazione completi. |

## 3. Architettura

### 3.1 Componenti

```
 Electron main process (Node.js)
 ───────────────────────────────────────────────────────────────
   Renderer (React)  ── IPC ──►  Storage engine
                                 ├─ indice (cartelle/file/dimensioni/date/SHA-256)
                                 ├─ chunker 16 MiB + cache di lettura + staging
                                 ├─ cifratura opzionale AES-256-GCM / scrypt
                                 └─ livello Telegram (GramJS, API ufficiale)
                                          │
                                          ▼
                                   canali Telegram privati
                                          ▲
   Sottosistema di montaggio             │
   server WebDAV 127.0.0.1:<porta>/<token>
        ▲
        │  WebDAV di loopback
   rclone 1.76.0 (incluso) ── cache VFS ──► WinFsp 2.2.26323 (installato a parte, con consenso)
                                                 │
                                                 ▼
                                              S:\  in Esplora file e nelle app Win32
```

- **Renderer React 19**: login (QR/telefono), Unità, Trasferimenti, Sincronizzazione,
  Impostazioni, Registro, Informazioni, onboarding, tray, barra di stato; dizionari
  italiano/inglese con test di parità.
- **Storage engine** (`src/main/engine`): indice delle cartelle e dei file, chunker
  da 16 MiB, cache di lettura limitata, staging dei caricamenti, upload riprendibili,
  eliminazione asincrona delle parti, merge dell'indice multi-dispositivo.
- **Livello Telegram** (`src/main/services/telegram`): autenticazione MTProto via
  GramJS 2.26.22, gestione canali, upload dei documenti con retry sui flood-wait,
  download a intervalli da 512 KiB allineati a 4096 byte, gestione cross-DC,
  refresh dei file reference, messaggi dell'indice, enumerazione in sola lettura.
- **Sottosistema di montaggio** (`src/main/mount`): server WebDAV legato a
  `127.0.0.1` con token casuale a 256 bit, `rclone.exe` ufficiale incluso,
  rilevamento/installazione di WinFsp, gestione degli errori di montaggio.
- **Sicurezza** (`src/main/engine/security.ts`, `session-vault.ts`,
  `session-policy.ts`): caveau con verifica della passphrase (mai la passphrase o
  la chiave su disco), cifratura AES-256-GCM per parte con AAD, derivazione scrypt
  (N=2^17, r=8, p=1), chiave di recupero esportabile, sessione Telegram cifrata
  con Windows DPAPI.
- **Packaging**: installer NSIS per utente e portable Windows x64, non firmati,
  con `docs/`, licenza e avvisi di terze parti inclusi in `resources/docs`.

### 3.2 Flusso dei dati

1. L'utente copia un file in `S:` da Esplora file.
2. WebDAV (loopback) inoltra la scrittura all'engine, che la registra nello staging
   locale e nell'indice.
3. Alla chiusura del file l'engine divide il contenuto in parti da 16 MiB (con
   margine di sicurezza 1,9/3,9 GiB per parte), cifra se richiesto e invia i
   documenti al canale privato.
4. L'indice viene salvato localmente e, in generazioni numerate, nel canale
   dell'unità: gli altri PC lo leggono e lo fondono.
5. In lettura l'engine ricompone le parti; per i file non cifrati chiede a Telegram
   solo i byte necessari, così anteprime e streaming funzionano anche a freddo.
6. L'eliminazione toglie subito il file dall'indice e mette in coda la cancellazione
   dei messaggi Telegram; se Telegram non risponde, la coda resta e ritenta.

Per i dettagli: [mount-architecture.md](mount-architecture.md),
[telegram-layer.md](telegram-layer.md), [aes-ige.md](aes-ige.md),
[DEV_GUIDE.md](DEV_GUIDE.md), [SECURITY.md](../SECURITY.md).

## 4. Difetti trovati e corretti

La storia del progetto è anche una storia di difetti trovati durante il collaudo.
La regola è stata: **niente affermazioni non provate**, ogni correzione con una
prova (test automatico, misura o verifica reale) e ogni limite dichiarato.

### 4.1 Dalla 1.0.0 alla 1.0.1 (primo collaudo con account reale)

| Difetto | Causa | Correzione | Prova |
| --- | --- | --- | --- |
| **Archivio remoto non collegato**: l'unità usava uno store locale/mock invece dell'account Telegram dopo login, ripristino sessione e riconnessione. | Il cablaggio tra sessione Telegram e store dell'engine non veniva eseguito nei tre percorsi di ingresso. | Lo store Telegram reale viene agganciato all'unità in tutti i percorsi (login, restore, reconnect). | Test automatici + verifica con account reale. |
| **Regione di trascinamento della finestra troppo estesa**: pulsanti e campi non cliccabili. | La drag region copriva tutta la finestra. | Trascinamento limitato alla barra del titolo. | Test `ui-drag-region`. |
| **Errori generici e non tradotti**, difficili da diagnosticare. | Le eccezioni venivano mostrate senza mappatura. | Ogni comando fallito produce un codice stabile, un messaggio tradotto e un suggerimento pratico, ed è registrato. | Test automatici + verifica UI. |
| **Sessione potenzialmente in chiaro** se DPAPI non era disponibile. | Fallback di salvataggio in chiaro. | Sessione solo DPAPI; il vecchio file in chiaro viene eliminato e ignorato. In 1.1.0 il fallback viene rimosso anche a livello di compilazione nella build di produzione. | Test di policy + ispezione `app.asar`. |
| **Link esterni arbitrari** aperti dal renderer. | Nessuna allowlist. | Solo URL `https` verso host di documentazione Telegram, con azione esplicita; gli altri vengono bloccati e registrati oscurati. | Test automatici. |
| **Impostazioni non applicate**: concorrenza upload/download, limite di velocità, nome dispositivo. | Valori salvati ma non usati dal motore dei trasferimenti. | Applicazione reale e immediata; nome dispositivo usato per la sessione. | Test + verifica reale. |
| **Lingua incoerente e titolo finestra variabile**. | Stringhe non sincronizzate tra schermate. | Titolo sempre «Siderale Drive», lingua applicata a tutta l'interfaccia. | Test di parità i18n. |
| **Quit non sempre disponibile** (prima del login o a unità smontata). | Voce del tray creata solo in alcuni stati. | Quit sempre presente nel tray e nella zona pericolosa. | Verifica UI. |
| **Cartella dei test inclusa nel pacchetto**. | Filtro di build mancante. | `dist/tests` escluso da installer e portable. | Ispezione `app.asar`. |
| **Capacità totale inventata («2 TB»/limite Premium)**. | Telegram non dichiara una quota. | UI con soli byte usati e etichetta **Illimitato**; l'avviso a 50 GB è un promemoria di uso responsabile configurabile. | Verifica UI + API spazio (`limitBytes: null`). |
| **Dipendenza AES GPL** (`@cryptography/aes`, transitiva di GramJS). | Il pacchetto upstream usava GPL. | Sostituita da `vendor/aes-ige`, implementazione AES/IGE/CTR originale MIT del progetto, con vettori di test (FIPS-197, OpenSSL IGE, differenziali). | Test `aes-shim` + `pnpm licenses`. |

### 4.2 Dalla 1.0.1 alla 1.0.2 (prestazioni e streaming)

| Difetto | Causa | Correzione | Prova |
| --- | --- | --- | --- |
| **Lista dell'unità non aggiornata in tempo reale**: un file copiato in Esplora file non compariva (o compariva solo con Aggiorna). | La pagina non si iscriveva agli eventi del backend. | Aggiornamento live con debounce 300 ms, guardia di sequenza, refresh su focus e dopo monta/smonta; misure finali: comparsa 5,4 s, rimozione 0,33 s. | Verifica UI reale + test. |
| **Range `getFile` non validi** (`LIMIT_INVALID`) per anteprime e seek: si scaricava l'intera parte da 16 MiB. | Offset/limiti non allineati alle regole dell'API. | Offset a 4096 byte, limiti potenza di due multipli di 4096, nessun attraversamento del confine di 1 MiB. | Test `getFile` + misura anteprime/streaming. |
| **Letture non cifrate a parti intere**, lente. | Il provider chiedeva sempre parti intere. | Intervalli esatti per i file non cifrati; le parti cifrate restano intere perché AES-GCM autentica tutto il payload. | Test + verifica reale. |
| **Shim AES/IGE lento** (0,37 MB/s su IGE 512 KiB). | Round-trip per blocco e allocazioni per chiamata. | Cipher ECB nativo persistente per istanza, IGE buffer-native, correzione endianness CTR; ~40× su IGE, chiamata AES 16 byte 41,5 → 1,04 µs. | Vettori + 3.446 input differenziali. |
| **Canale perso dopo un nuovo login** (dialog list non aggiornata). | L'access hash del canale non veniva persistito. | Salvataggio in `index.json` (`meta.driveChannelAccessHash`) e risoluzione con `channels.getChannels`, fallback su canale configurato o ricreazione. | Test `channel-recovery` + logout/relogin reale. |
| **Diagnosi WebDAV insufficiente**. | Nessun log di metodo/stato/durata. | Log di metodo, percorso canonico, stato e durata, con codici errore stabili e nessun segreto. | Test montaggio. |
| **Test DC che colpiva la produzione**. | GramJS con `testServers` cambia solo gli URL WebSocket. | L'harness forza il DC di test via `SIDERALE_TEST_DC_ID/_ADDRESS/_PORT`. Il Test DC resta poi bloccato lato server (`PHONE_CODE_INVALID`). | Report 1.0.2 + fonte ufficiale. |

### 4.3 Dalla 1.0.2 alla 1.1.0 (completamento e privacy)

| Difetto | Causa | Correzione | Prova |
| --- | --- | --- | --- |
| **Eliminazione incompleta e invisibile**: era un effetto collaterale del montaggio, senza azione, conferma, stato o retry. | Il comando WebDAV `DELETE` non aveva un flusso di primo livello nel prodotto. | Azione **Elimina** su riga, menu, dettagli e selezione multipla; stesso flusso per Esplora file; conferma con nome/numero/dimensione e avviso definitivo; stato in sospeso, retry persistente illimitato, pulizia di cache/staging/cronologia. | Test del motore di eliminazione, e2e 22/22 + prova reale 3 MB del proprietario. |
| **Nessuna azione di eliminazione in Trasferimenti**. | La pagina aveva solo «Pulisci completati». | Colonna **Azioni** con **Elimina** per trasferimenti completati, in corso e in coda, con conferma. | Test di cablaggio UI. |
| **Log con nomi di file e percorsi**, tombe dell'indice con nome/dimensione/hash. | Formato di log e tombstone non minimizzato. | Log anonimi (operazione, codice, stato, durata) con eliminazione dei vecchi log al primo avvio; tombe anonime con pulizia TTL (7 giorni); «Cancella registro e cronologia». | Test privacy (22/22 e2e inclusi log/tombe) + revisione codice. |
| **Export della chiave di recupero solo nella cartella dati**, vecchie copie non segnalate. | L'export scriveva in una posizione fissa. | Finestra di salvataggio nativa su percorso scelto (es. USB) con avviso offline; rilevamento e proposta di rimozione del vecchio file. | Test export + verifica UI. |
| **Caveau bloccato scoperto tardi** (al montaggio/lettura) con `E_VAULT_LOCKED`. | Nessun prompt all'avvio. | Prompt della passphrase all'avvio quando la cifratura è attiva e il caveau è bloccato. | Test di avvio + verifica UI. |
| **Fallback di sessione in chiaro ancora compilato** nella build di produzione (solo test bundle). | Flag di compilazione non forzato. | `__SIDERALE_ALLOW_PLAINTEXT__` false in produzione; verifica che la stringa `SIDERALE_ALLOW_PLAINTEXT_SESSION` non sia presente in `app.asar`; percorso in chiaro solo nel bundle di test. | Test + ispezione pacchetto. |
| **Mancanza di una pagina di storia del progetto e dei metadati di citazione**. | Documentazione incompleta per la pubblicazione. | Questo documento, README semplificato IT/EN, `CITATION.cff`, `.zenodo.json`, `NOTICE`, `AUTHORS`, TRADEMARK aggiornato. | Revisione. |

> **Onestà sul collaudo.** Lo storico delle versioni è accompagnato da prove, ma
> non tutto è stato provato. Vedi la sezione 7.

## 5. Decisioni di progetto

### 5.1 Clean room

Nessun codice è stato copiato da altri progetti che usano Telegram come archivio.
L'implementazione nasce dalla documentazione pubblica dell'API di Telegram e dalle
librerie elencate in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md). La scelta
è anche una decisione di licenza e di responsabilità: ciò che non è nostro non
entra nel repository senza la sua licenza.

### 5.2 Licenze

- **Codice MIT** ([LICENSE](../LICENSE)): uso, modifica e redistribuzione liberi
  mantenendo l'avviso di copyright. Dalla 1.1.0 i file sorgente portano
  l'header `SPDX-License-Identifier: MIT` e il copyright (verifica locale:
  **180/180** file idonei tra `src/`, `tests/`, `scripts/`, `vendor/`; nessuna eccezione).
  I `.d.ts` ambient e i file minificati sono esclusi per scelta dal runner
  `scripts/add-spdx.mjs`).
- **Marchio riservato** ([TRADEMARK.md](../TRADEMARK.md)): nome, logo, icone,
  grafica e schermate non sono MIT; i fork devono cambiare nome e asset visivi.
- **Niente GPL/AGPL nell'albero di produzione**: la dipendenza AES GPL trascinata
  da GramJS è stata sostituita dallo shim MIT originale (`vendor/aes-ige`).
- **WinFsp**: l'installer ufficiale, non modificato, viene ridistribuito con
  l'eccezione FLOSS della GPLv3; non è collegato al codice di Siderale Drive. La
  notice è riportata in licenza, documenti e schermata Informazioni.
- **Componenti di terze parti**: Electron, Chromium, Node.js, React, GramJS,
  qrcode, rclone restano con le loro licenze permissive.

### 5.3 Sicurezza

- **Sessione solo DPAPI**, mai in chiaro; nella 1.1.0 il fallback in chiaro è
  compilato fuori dalla build di produzione.
- **Montaggio su loopback** con token casuale a 256 bit: il server WebDAV non
  ascolta sulla rete.
- **Renderer isolato** con CSP stretta e IPC tipizzato; i collegamenti esterni
  passano da un'allowlist.
- **Caveau** che non salva passphrase né chiave; verifica tramite password-verifier;
  cifratura autenticata per parte.
- **Log anonimi e oscurati**, con migrazione dei log esistenti; tombe anonime.
- **Nessuna telemetria**, nessun server del progetto, nessun controllo aggiornamenti.
- **Installazione con consenso**: WinFsp solo dopo UAC esplicito; l'app gira
  sempre con `asInvoker`.
- **Eliminazione con coda persistente**: un errore di rete non fa sparire la
  richiesta né i file in modo incoerente.

### 5.4 Privacy

- Il solo traffico in uscita è verso l'API di Telegram.
- I metadati locali restano locali; i log non contengono nomi di file o percorsi.
- La cifratura è opzionale e lato client: senza cifratura i file sono documenti
  Telegram normali, tecnicamente accessibili a Telegram (dichiarato ovunque).
- La chiave di recupero è esportabile su un supporto scelto e conservabile offline.
- Il registro e la cronologia dei trasferimenti si possono cancellare in un gesto.
- I file eliminati non lasciano copie locali (cache, staging, cronologia).

### 5.5 Esperienza utente

- **Spazio onesto**: niente capacità inventata; byte usati, «Illimitato» e un
  promemoria configurabile.
- **Eliminazione senza cestino ma con conferma**: si dice chiaramente che è
  definitiva, si mostra cosa si sta eliminando e si tiene traccia dello stato.
- **Tempi reali dichiarati**: 5,4 s per la comparsa di un file, 0,33 s per una
  rimozione, ~60 s per la sincronizzazione tra PC.
- **Multi-PC prudente**: un solo scrittore per volta, conflitti conservati con
  rinomina `(conflitto AAAA-MM-GG)`, nessuna cancellazione silenziosa.
- **Diagnosi leggibile**: errori tradotti con suggerimento e Registro consultabile.

### 5.6 Multi-dispositivo

L'indice vive localmente e nel canale in **generazioni numerate**; ogni PC scarica,
fonde e ripubblica. Le eliminazioni viaggiano come **tombe anonime** (senza nome,
dimensione o hash) con pulizia TTL. Se due PC creano lo stesso nome nello stesso
istante, entrambe le copie restano e una viene rinominata: la priorità è non perdere
dati, non l'uniformità del nome.

## 6. Strumenti AI e metodo di lavoro

Il progetto è stato sviluppato con l'assistenza di strumenti AI, usati come
collaboratori sotto la direzione dell'autore (che resta nessuna eccezione: tutti i file idonei hanno l'header.
- **DeepSeek** — sviluppo e collaudo: implementazione, test automatici, esecuzioni
  di verifica, misurazioni e stesura della documentazione.

Metodo:

1. **Prima la prova, poi la frase.** Ogni affermazione pubblica (test, tempi,
   correzioni) è stata legata a un test, una misura o una verifica reale; ciò che
   non era stato provato è dichiarato come non provato.
2. **Registro dei difetti.** Ogni difetto trovato è stato riprodotto, corretto e
   verificato, e la sua storia è rimasta nella documentazione e nel CHANGELOG.
3. **Separazione dei ruoli.** Build, test automatici, prove reali e documentazione
   sono passaggi distinti; il collaudo reale è stato eseguito solo con il consenso
   del proprietario dell'account e del secondo PC.
4. **Niente pubblicazione non verificata.** I materiali di questa release sono
   pronti per GitHub/Zenodo/YouTube ma non vengono pubblicati dal processo di
   documentazione; hash, link e asset definitivi vengono inseriti al momento della
   pubblicazione.

## 7. Collaudo: cosa è stato provato e cosa no

### 7.1 Storico provato

- **1.0.1**: correzioni verificate da suite automatiche e da un collaudo leggero
  sull'account reale del proprietario; Build/typecheck/test verdi.
- **1.0.2**: **124/124** test unit/integration e **105/105** mount/WebDAV; test con
  account reale per operazioni file, anteprime a freddo, streaming VLC, letture a
  intervallo e benchmark AES; logout/relogin reale eseguito due volte; «Cerca
  modifiche ora» verificato dal vivo; tutte le prove cancellate. Dettagli in
  [CHANGELOG.md](../CHANGELOG.md).
- **1.1.0 (finale, 2026-12-03)**: **162/162** test unit/integration (inclusi 18 test su eliminazione/privacy, sessione/caveau, recupero e cablaggio UI) e **105/105** mount/WebDAV; **22/22** end-to-end su istanza `--local-test` per eliminazione/privacy (`artifacts/e2e-110.json`); **5/5** controlli cifratura/caveau su `--local-test` (`artifacts/local-encryption-110.json`: attivazione, caveau bloccato dopo riavvio, prompt passphrase all'avvio, sblocco dal prompt, unità montata). **Eliminazione reale provata dal proprietario** su un account Telegram reale: **3 MB caricati** (3 file da 1 MB) e **tutti eliminati** — uno da Unità, uno da Trasferimenti, uno da Esplora file; canale da 1 a 4 messaggi dopo l'upload e a 2 dopo l'eliminazione; indice finale `active=0`, tombe anonime, staging pulito, storico e registro senza nomi; sessione attiva, `S:` montata e vuota; nessun logout/login. Totale caricato nella release: 3 MB (limite 50 MB rispettato). Build `Siderale-Drive-Setup-1.1.0.exe` / `-Portable-1.1.0.exe` con SHA-256 in `SHA256SUMS.txt`. Evidenze: `artifacts/` e [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md) (pubblicato con la release).

### 7.2 Non provato (dichiarato)

- **Cifratura e caveau**: verificati solo su un'istanza isolata `--local-test` con
  storage mock, **non** sull'account reale (5/5 controlli: attivazione, blocco dopo
  riavvio, prompt all'avvio, sblocco, montaggio). Il logout/relogin reale è stato
  eseguito nella 1.0.2 (due volte) ma **non è stato ripetuto** nella 1.1.0: la prova
  reale di eliminazione ha usato la sessione esistente, senza logout/login.
- **Prova reale su un secondo PC**: **non eseguita** (consenso assente);
  [PROVA_DUE_PC.md](PROVA_DUE_PC.md) è una procedura pronta, non un verbale.
- **Test DC ufficiale di Telegram**: **bloccato** al passaggio di accesso.
  `auth.sendCode` riesce, ma l'accesso con i numeri riservati restituisce
  `PHONE_CODE_INVALID`. Unica fonte ufficiale consultata:
  <https://core.telegram.org/api/auth#test-accounts> (numeri `99966XYYYY`, codice
  `XXXXX`, X in 1..3). L'harness è pronto; serve un account di test pre-registrato.
- **Miniature PDF**: Windows sul PC di prova non ha un provider di anteprime PDF
  (`0x8004B200`); non dipende dall'app.
- **Firma del codice**: assente; SmartScreen può avvisare.
- **Menu del tray**: non automatizzabile via CDP; verificato solo manualmente.

## 8. Lezioni apprese e limiti residui

1. **Il collaudo reale non si improvvisa**: servono account, consenso e un secondo
   PC. Il progetto ha scelto di dichiarare i buchi invece di simularli.
2. **Le eliminazioni sono la parte difficile**: Telegram elimina in modo asincrono,
   con flood-wait e rate limit; serve una coda persistente, visibile e ritentabile.
3. **La privacy si costruisce nei dettagli**: log, tombe e vecchi file di recupero
   sono punti di fuga facili quanto il contenuto dei file.
4. **La licenza va progettata prima**: la dipendenza GPL transitiva è stata trovata
   solo al primo controllo delle licenze ed è stata sostituita con codice proprio.
5. **Limiti residui**: solo Windows 10/11 x64; binari non firmati; nessun
   aggiornamento automatico; cifratura non provata sul reale; multi-PC reale non
   eseguito; Test DC bloccato; un solo scrittore alla volta; nessun cestino.

## 9. Documenti correlati

| Documento | Contenuto |
| --- | --- |
| [README](../README.md) · [README.it](../README.it.md) | Pagina di presentazione semplificata IT/EN |
| [MANUALE_IT.md](MANUALE_IT.md) · [MANUAL_EN.md](MANUAL_EN.md) | Manuali utente 1.1.0 |
| [CHANGELOG.md](../CHANGELOG.md) | Storico delle release con Added/Changed/Fixed/Security/Docs/Media |
| [DEV_GUIDE.md](DEV_GUIDE.md) | Guida per sviluppatori: build, test, struttura |
| [SECURITY.md](../SECURITY.md) | Politica di sicurezza e modello di minaccia |
| [FAQ.md](FAQ.md) · [USO_RESPONSABILE.md](USO_RESPONSABILE.md) | Domande frequenti e uso responsabile |
| [PROVA_DUE_PC.md](PROVA_DUE_PC.md) | Procedura di prova su due PC (guida, non eseguita) |
| [aes-ige.md](aes-ige.md) · [telegram-layer.md](telegram-layer.md) · [mount-architecture.md](mount-architecture.md) | Note tecniche |
| [FUNZIONI_UI.md](FUNZIONI_UI.md) | Inventario funzioni UI |
| [TEST_REPORT_1.1.0.md](TEST_REPORT_1.1.0.md) | Report di collaudo 1.1.0: suite, e2e, prova reale di eliminazione, evidenze *(pubblicato con la release)* |
| [CITATION.cff](../CITATION.cff) · [.zenodo.json](../.zenodo.json) | Citazione e metadati Zenodo |
| [AUTHORS](../AUTHORS) · [NOTICE](../NOTICE) · [TRADEMARK.md](../TRADEMARK.md) | Autori, avvisi e marchio |
