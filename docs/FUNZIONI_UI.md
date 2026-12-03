# Siderale Drive 1.1.0 — Inventario funzioni UI

Inventario esaustivo dei controlli visibili e interattivi dell'interfaccia, raggruppati per pagina/area, da usare come matrice di collaudo. Le etichette sono riportate in **italiano / inglese**; i nomi delle API si riferiscono a `window.siderale` (bridge preload → IPC).

L'inventario di base è quello consolidato nella 1.0.2 (sezioni 1–12, ancora valido); la **sezione 13** elenca i controlli e i comportamenti aggiunti nella **1.1.0**.

**Legenda stati:** `D` = disabilitato in certe condizioni · `L` = stato di caricamento/spinner · `C` = richiede conferma · `E` = errore tradotto mostrato (toast o banner) · `V` = stato vuoto dedicato · `—` = nessuno stato speciale.

**Note generali**

- La lingua segue `Impostazioni → Generale → Lingua` (`auto` = lingua di Windows via `NodeInfo.systemLanguage`); la schermata di accesso mostra il selettore IT/EN.
- Scorciatoie globali: `Ctrl+1…6` cambiano pagina; `Esc` chiude modali/pannelli; `Tab`/`Shift+Tab` navigano; i controlli hanno anelli di focus visibili.
- I toast compaiono per esito di azioni (successo/errore/avviso/info), si chiudono con la X o automaticamente.

---

## 1. Guscio, navigazione e finestra

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| G-01 | Unità / Drive | Apre la pagina Unità (`#/drive`) | nessuna (hash router) | attivo |
| G-02 | Trasferimenti / Transfers | Apre la pagina Trasferimenti (`#/transfers`) | nessuna | attivo |
| G-03 | Sincronizzazione / Sync | Apre la pagina Sincronizzazione (`#/sync`) | nessuna | attivo |
| G-04 | Impostazioni / Settings | Apre la pagina Impostazioni (`#/settings`) | nessuna | attivo |
| G-05 | Registro / Log | Apre la pagina Registro (`#/logs`) | nessuna | attivo |
| G-06 | Informazioni / About | Apre la pagina Informazioni (`#/about`) | nessuna | attivo |
| G-07 | Impostazioni account / Open account settings (ingranaggio nella card account) | Apre le Impostazioni | nessuna | attivo |
| G-08 | Ctrl+1…6 | Cambia pagina da tastiera | nessuna | — |
| G-09 | Vai al contenuto / Skip to content | Porta il focus al contenuto principale | nessuna | visibile solo con focus |
| G-10 | Barra del titolo / Drag strip (trascinamento finestra) | Sposta la finestra; solo la striscia superiore di 40 px o la titlebar sono trascinabili | Electron (`-webkit-app-region`) | sempre attivo |
| G-11 | Riduci / Ingrandisci / Chiudi (controlli nativi) | Controlli finestra del sistema in alto a destra | Electron `titleBarOverlay` | nativi |
| G-12 | Chiusura notifica / Dismiss notification | Chiude un toast | nessuna | auto-dismiss |
| G-13 | Annulla / Cancel + Conferma / Confirm (dialogo di conferma) | Annulla o conferma un'azione distruttiva | dipende dall'azione | `C` |
| G-14 | Chiudi / Close (X, sfondo, Esc) | Chiude il modale aperto | nessuna | — |
| G-15 | Mostra/Nascondi dettagli / Show-Hide details | Apre/chiude il pannello dettagli (Unità, Trasferimenti) | nessuna | `Esc` chiude |
| G-16 | Riprova / Retry (schermata di errore grave) | Ricarica la finestra | `window.location.reload` | solo dopo crash |
| G-17 | Errore di caricamento pagina / Page load error | Mostra dettaglio e pulsante Riprova | nessuna | `E` |
| G-18 | Menu account (pannello in basso a sinistra) / Account menu | Apre il menu con “Impostazioni account” e “Esci dall'account Telegram”; l'uscita chiede conferma e chiama il logout | `auth:logout` | `C`, `E`, fase `logged_out` |

---

## 2. Login (accesso)

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| L-01 | QR code / QR code (tab) | Mostra il pannello QR; senza credenziali API mostra il segnaposto "Codice QR non disponibile" | `auth:start-qr` (auto) | `D` rigenerazione senza credenziali |
| L-02 | Numero di telefono / Phone number (tab) | Passa al flusso telefono; da codice/password annulla e rigenera il QR | `auth:cancel`, `auth:start-qr` | `L` durante cambio |
| L-03 | Rigenera codice / Refresh code | Chiede un nuovo codice QR | `auth:start-qr` | `D` se `credentials.configured=false`, `L` |
| L-04 | Inserisci credenziali API / Enter API credentials | Apre il modale credenziali API | nessuna | visibile solo senza credenziali |
| L-05 | Come ottenere un api_id / How to get an api_id | Apre my.telegram.org | `app:open-external('telegramApi')` | `E` |
| L-06 | Invia codice / Send code | Invia il numero per ricevere il codice | `auth:phone(phone)` | `L`, `E` (`E_PHONE_INVALID`, `E_FLOOD_WAIT`, `E_NETWORK`…) |
| L-07 | Torna al QR code / Back to QR code (form telefono) | Torna al QR | `auth:cancel` + `auth:start-qr` | `L` |
| L-08 | Verifica / Verify | Verifica il codice di accesso | `auth:code(code)` | `L`, `E` (`E_CODE_INVALID`, `E_FLOOD_WAIT`…) |
| L-09 | Indietro / Back (codice, password) | Annulla il flusso e rigenera il QR | `auth:cancel` + `auth:start-qr` | `L` |
| L-10 | Annulla / Cancel (codice, password) | Annulla l'accesso e torna al QR | `auth:cancel` + `auth:start-qr` | `L` |
| L-11 | Accedi / Sign in (password 2FA) | Invia la password di verifica in due passaggi | `auth:password(password)` | `L`, `E` (`E_PASSWORD_INVALID`) |
| L-12 | Mostra/Nascondi password / Show-Hide password | Alterna visibilità della password | nessuna | — |
| L-13 | IT / EN | Cambia lingua e la salva | `settings:update({language})` | attivo |
| L-14 | Credenziali API: campo api_id | Inserimento api_id numerico | nessuna (form) | `E` validazione |
| L-15 | Credenziali API: campo api_hash + occhio | Inserimento api_hash (32 hex), mostra/nascondi | nessuna (form) | `E` validazione |
| L-16 | Salva credenziali / Save credentials | Salva api_id/api_hash, poi suggerisce di rigenerare il QR | `credentials:set(apiId, apiHash)` | `L`, `E` (`E_INVALID_ARGUMENT`), stato successo |
| L-17 | Rigenera codice QR / Regenerate QR code (dopo salvataggio) | Chiude il modale e chiede un nuovo QR | `auth:start-qr` | `L` |
| L-18 | Chiudi / Close (stato successo) | Chiude il modale credenziali | nessuna | — |
| L-19 | Annulla / Cancel (modale credenziali) | Chiude senza salvare | nessuna | — |
| L-20 | Come ottenere un api_id / How to get an api_id (modale) | Apre my.telegram.org | `app:open-external('telegramApi')` | `E` |
| L-21 | Banner errore accesso | Mostra codice errore tradotto + suggerimento pratico | — | `E` (`role=alert`) |

---

## 3. Unità (drive S:)

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| D-01 | Aggiorna / Refresh | Ricarica elenco, stato unità e spazio senza flicker | `drive:list`, `drive:status`, `drive:space` | — |
| D-02 | Mostra/Nascondi dettagli / Show-Hide details | Apre/chiude il pannello dettagli | nessuna | `Esc` chiude |
| D-03 | Monta / Mount · Smonta / Unmount | Monta o smonta l'unità; smontaggio con conferma | `drive:mount`, `drive:unmount` | `L`, `C` (smontaggio), `E` (titolo operazione) |
| D-04 | Apri in Esplora file / Open in File Explorer | Apre l'unità in Esplora file | `drive:open-explorer` | `D` se non montata, `E` |
| D-05 | Installa componente / Install component (pannello WinFsp) | Avvia l'installazione di WinFsp | `drive:install-driver` | `L`, `E`, esiti started/declined/already_installed |
| D-06 | Monta / Mount (avviso "unità non montata") | Monta l'unità | `drive:mount` | `L`, `E` |
| D-07 | Breadcrumb Unità / segmenti cartella | Naviga cartelle | `drive:list(path)` | `L` scheletro, `E` + Riprova |
| D-08 | Card cartella (click) | Seleziona la cartella e apre i dettagli | nessuna | selezionata |
| D-09 | Card cartella (doppio clic / Invio) | Apre la cartella | `drive:list(path)` | `L` |
| D-10 | Riga file (click / Invio / Spazio / frecce) | Seleziona il file, apre i dettagli | nessuna | selezionata |
| D-11 | Chiudi dettagli / Close details (X o Esc) | Chiude il pannello | nessuna | — |
| D-12 | Apri / Open (dettaglio file) | Apre il percorso del file in Esplora file | `drive:reveal(path)` | `E`, toast informativo |
| D-13 | Apri / Open (dettaglio cartella) | Apre la cartella nella pagina | `drive:list(path)` | `L` |
| D-14 | Mostra / Show (dettaglio) | Apre l'unità in Esplora file | `drive:open-explorer` | `E` |
| D-15 | Chiudi / Close (dettaglio) | Chiude il pannello | nessuna | — |
| D-16 | Copia percorso / Copy path | Copia il percorso negli appunti | clipboard | toast copiato/errore |
| D-17 | Copia SHA-256 / Copy SHA-256 | Copia l'hash SHA-256 | clipboard | `D` se hash assente, toast |
| D-18 | Apri in Esplora file / Open in File Explorer (pannello vuoto) | Apre l'unità | `drive:open-explorer` | `E` |
| D-19 | Aggiorna / Refresh (pannello vuoto) | Ricarica contenuti e spazio | `drive:list`, `drive:status/space` | — |
| D-20 | Aggiorna / Riprova (stato vuoto o errore elenco) | Ricarica l'elenco | `drive:list` | `L`, `E` |
| D-21 | Annulla / Cancel · Smonta unità / Unmount drive (conferma) | Conferma lo smontaggio | `drive:unmount` | `C`, `L`, `E` |
| D-22 | Aggiornamento automatico (nessun controllo) | Eventi `drive`/`space` (Explorer, trasferimenti, merge multi-PC), debounce 300 ms + guardia sequenza; refresh anche su focus finestra e dopo monta/smonta | `drive:list` silenzioso, `drive:status`, `drive:space` | nessuno scheletro/flicker |

**Aggiornamento automatico in dettaglio:** la pagina si iscrive agli eventi `drive` e `space` emessi dal backend a ogni modifica strutturale (scritture WebDAV/rclone da Explorer, completamento trasferimenti, merge dell'indice da altri PC). I trigger ravvicinati vengono coalesciti con debounce di 300 ms (`LIVE_REFRESH_DELAY_MS`); l'elenco della cartella corrente viene ricaricato in modo silenzioso (nessuno scheletro, si mantiene lo stato di selezione/scroll) e vengono aggiornati breadcrumb, conteggi, totali e spazio usato. Ogni richiesta ha un id di sequenza: una risposta lenta per una richiesta precedente (o per una cartella già abbandonata) viene scartata. Un ulteriore refresh scatta sul focus della finestra e al termine di monta/smonta; il pulsante "Aggiorna" resta disponibile.

---

## 4. Trasferimenti

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| T-01 | Tutti / All · In corso / Active · In coda / Queued · Completati / Completed · Errori / Errors | Filtra la tabella | nessuna | attivo |
| T-02 | Pulisci completati / Clear completed | Rimuove i trasferimenti completati | `transfers:clear` | `D` se nessun completato, `E`, toast |
| T-03 | Aggiorna / Refresh | Ricarica la lista trasferimenti | `transfers:list` | — |
| T-04 | Mostra/Nascondi dettagli / Show-Hide details | Apre/chiude il pannello dettagli | nessuna | `Esc` chiude |
| T-05 | Riga trasferimento (click / Invio / Spazio) | Seleziona il trasferimento e apre i dettagli | nessuna | selezionata |
| T-06 | Metti in pausa / Pause (riga e pannello) | Mette in pausa un trasferimento in corso | `transfers:pause(id)` | `E` (titolo operazione), toast |
| T-07 | Riprendi / Resume (riga e pannello) | Riprende un trasferimento in pausa | `transfers:resume(id)` | `E`, toast |
| T-08 | Riprova / Retry (riga e pannello) | Tenta di riavviare trasferimenti falliti/annullati | `transfers:resume(id)` (best effort) | `E`, toast |
| T-09 | Annulla trasferimento / Cancel transfer (riga e pannello) | Annulla il trasferimento previa conferma | `transfers:cancel(id)` | `C`, `E`, toast |
| T-10 | Annulla / Cancel · Annulla trasferimento / Cancel transfer (conferma) | Conferma o annulla la cancellazione | `transfers:cancel(id)` | `C` |
| T-11 | Chiudi / Close (pannello o Esc) | Chiude il pannello dettagli | nessuna | — |
| T-12 | Copia percorso / Copy path (pannello) | Copia il percorso del file | clipboard | toast |
| T-13 | Aggiornamento live (nessun controllo) | La tabella si aggiorna dagli eventi `transfers` | eventi `transfers` | — |
| T-14 | Stati vuoti dei filtri | Messaggi dedicati per ogni filtro senza risultati | nessuna | `V` |

---

## 5. Sincronizzazione

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| S-01 | Rianalizza / Rescan | Rilegge i media Telegram in sola lettura (scansione media) | `sync:rescan` | `D` se nessun canale selezionato, `L`/barra scansione, `E`, toast esito |
| S-02 | Cerca modifiche ora / Check for changes now | Cerca e unisce aggiornamenti dell'indice da altri dispositivi (diverso da Rianalizza) | `sync:check()` → `{merged, generation, online}` (nuova API 1.0.2) | `L`, `D` durante la scansione; successo se `merged`, info se nessuna modifica, avviso offline con messaggio `E_NOT_AUTHENTICATED`; se API assente avviso `E_NOT_SUPPORTED` |
| S-03 | Seleziona tutti / Select all | Seleziona tutti i canali per l'indicizzazione | `sync:select(ids)` | `D` se tutti selezionati, `E` |
| S-04 | Deseleziona tutti / Deselect all | Deseleziona tutti i canali | `sync:select([])` | `D` se nessuno selezionato, `E` |
| S-05 | Checkbox canale | Attiva/disattiva un canale per l'indicizzazione | `sync:select(ids)` | ottimistico, `E` (titolo operazione) |
| S-06 | Indicatore scansione (non interattivo) | Mostra avanzamento della scansione in corso | evento `sync` | `L` |

---

## 6. Impostazioni

### 6.1 Navigazione e azioni comuni

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-01 | Account / Account · Generale / General · Unità e cache / Drive & cache · Prestazioni / Performance · Sicurezza / Security · Sincronizzazione / Synchronisation · Avanzate / Advanced | Cambia la sezione visualizzata; la sezione Account mostra nome, stato, dispositivo, unità e il pulsante di uscita | nessuna | attiva |
| I-02 | Aggiorna / Refresh | Ricarica stato sicurezza e credenziali | `security:state`, `credentials:state` | — |

### 6.2 Generale

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-03 | Lingua / Language | Sceglie Automatico/Italiano/English e applica subito | `settings:update({language})` | attivo |
| I-04 | Avvio con Windows / Start with Windows | Attiva l'avvio automatico all'accesso | `settings:update({startWithWindows})` + login item di sistema | — |
| I-05 | Riduci nella barra delle applicazioni / Minimise to the notification area | La chiusura finestra minimizza nel tray | `settings:update({minimizeToTray})` | — |
| I-06 | Riduci animazioni / Reduce motion | Disattiva le animazioni | `settings:update({reduceMotion})` | — |
| I-07 | Nome dispositivo / Device name | Imposta il modello dispositivo mostrato da Telegram nelle sessioni attive (conferma su blur/Invio) | `settings:update({deviceName})` | `E` validazione lunghezza |

### 6.3 Unità e cache

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-08 | Lettera unità / Drive letter | Sceglie la lettera E–Z | `settings:update({driveLetter})` | — |
| I-09 | Monta all'avvio / Mount at startup | Monta l'unità all'avvio | `settings:update({autoMount})` | — |
| I-10 | Nome canale di archiviazione / Storage channel name | Titolo del canale Telegram dedicato (conferma su blur/Invio) | `settings:update({channelTitle})` | `E` validazione |
| I-11 | Canali come cartelle di primo livello / Channels as top-level folders | Mostra ogni canale come cartella radice | `settings:update({topLevelChannelsEnabled})` | — |
| I-12 | Capacità archivio / Storage capacity (∞ Illimitato) | Informativa: Telegram non applica una quota totale | nessuna | sola lettura |
| I-13 | Dimensione massima cache / Maximum cache size | Sceglie il limite cache locale | `settings:update({cacheMaxBytes})` | — |
| I-14 | Dimensione massima staging / Maximum staging size | Sceglie il limite staging locale | `settings:update({stagingMaxBytes})` | — |

### 6.4 Prestazioni

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-15 | Caricamenti simultanei / Concurrent uploads (− / +) | Imposta il parallelismo upload 1–2 | `settings:update({uploadConcurrency})` | `D` ai limiti |
| I-16 | Download simultanei / Concurrent downloads (− / +) | Imposta il parallelismo download 1–4 | `settings:update({downloadConcurrency})` | `D` ai limiti |
| I-17 | Limite di velocità / Speed limit | Limite per caricamenti/download; 0 = illimitato | `settings:update({speedLimitKBps})` | — |
| I-18 | Promemoria spazio usato / Used space reminder | Soglia del promemoria di uso responsabile | `settings:update({spaceWarnBytes})` | — |

### 6.5 Sicurezza

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-19 | Attiva cifratura / Enable encryption | Apre il modale di attivazione | nessuna | visibile se cifratura off |
| I-20 | Passphrase + Conferma passphrase (modale) | Imposta e conferma la passphrase | nessuna (form) | `E` debole/non coincidente, indicatore robustezza |
| I-21 | Attiva cifratura / Enable encryption (conferma modale) | Attiva la cifratura | `security:enable(passphrase)` | `L`, `E`, toast successo |
| I-22 | Annulla / Cancel (modale cifratura) | Chiude il modale | nessuna | — |
| I-23 | Esporta chiave di recupero / Export recovery key | Previa conferma, esporta la chiave di recupero; dall'app sbloccata non richiede di reinserire la passphrase, con caveau bloccato l'operazione fallisce finché non viene sbloccato | `security:export-recovery` | `C`, `E` (`E_VAULT_LOCKED` se bloccato), toast con percorso |
| I-24 | Disattiva cifratura / Disable encryption | Apre il modale di disattivazione | nessuna | visibile se cifratura on |
| I-25 | Disattiva / Disable (modale) | Disattiva la cifratura con passphrase | `security:disable(passphrase)` | `L`, `E`, toast |
| I-26 | Annulla / Cancel (modale disattivazione) | Chiude il modale | nessuna | — |

### 6.6 Sincronizzazione

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-27 | Sincronizzazione attiva / Sync enabled | Abilita/disabilita l'indicizzazione | `settings:update({syncEnabled})` | — |
| I-28 | Gestisci canali / Manage channels | Apre la pagina Sincronizzazione | nessuna (`#/sync`) | — |

### 6.7 Avanzate

Dieci controlli (I-29…I-38); **I-37** è il nuovo logout dell'account e **I-38** è l'uscita dall'app. Il menu del tray resta con 5 voci (M-01…M-05): il logout è solo nelle Impostazioni.

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| I-29 | api_id (campo) | Inserimento api_id | nessuna (form) | `E` validazione |
| I-30 | api_hash (campo) | Inserimento api_hash | nessuna (form) | `E` validazione |
| I-31 | Salva credenziali / Save credentials | Salva le proprie credenziali API | `credentials:set(apiId, apiHash)` | `L`, `E`, toast |
| I-32 | Rimuovi credenziali / Remove credentials | Elimina le credenziali personali | `credentials:clear` | `D` se non configurate, `E`, toast |
| I-33 | Come ottenere un api_id / How to get an api_id | Apre my.telegram.org | `app:open-external('telegramApi')` | `E` |
| I-34 | Apri cartella dati / Open data folder | Apre la cartella dati | `app:open-data-dir` | `E` |
| I-35 | Apri cartella registro / Open log folder | Apre la cartella dei log | `app:open-log-dir` | `E` |
| I-36 | Ripristina impostazioni / Reset settings | Ripristina i valori predefiniti previa conferma | `settings:reset` | `C`, `E`, toast |
| I-37 | Esci dall'account Telegram / Sign out of Telegram account (sezione Account) | Smonta `S:`, ferma i trasferimenti, scollega l'archivio, tenta il logout lato server, cancella la sessione locale e torna ad accesso/QR; file su Telegram, credenziali API, indice e impostazioni restano | `auth:logout` | `C` (conferma danger), `L`, `E`, toast; fase `logged_out` |
| I-38 | Esci da Siderale Drive / Quit Siderale Drive (Zona pericolosa) | Chiude l'app previa conferma | `app:quit` | `C`, `E` |

---

## 7. Registro

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| R-01 | Pausa aggiornamenti / Pause updates · Riprendi aggiornamenti / Resume updates | Sospende/riprende il polling live | nessuna (poll `logs:list`) | `aria-pressed` |
| R-02 | Esporta registro / Export log | Esporta il registro e mostra il percorso | `logs:export` | `E`, toast con percorso |
| R-03 | Svuota registro / Clear log | Cancella le voci in memoria previa conferma | `logs:clear` | `C`, `E`, toast |
| R-04 | Apri cartella registro / Open log folder | Apre la cartella dei log | `app:open-log-dir` | `E` |
| R-05 | Cerca nel registro / Search the log | Filtra per testo (scope/messaggio) | nessuna (filtro locale) | — |
| R-06 | Tutti / All · Debug · Info · Avvisi / Warnings · Errori / Errors | Filtra per livello | nessuna | attivo |
| R-07 | Aggiornamento live (nessun controllo) | Polling ogni 1,5 s finché attivo | `logs:list` | massimo 300 righe |

---

## 8. Informazioni

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| A-01 | Leggi la licenza / Read the license | Apre il documento di licenza | `app:open-external('license')` | `E` |
| A-02 | Avvisi di terze parti / Third-party notices (card licenza) | Apre gli avvisi di terze parti | `app:open-external('thirdParty')` | `E` |
| A-03 | Manuale utente / User manual | Apre il manuale | `app:open-docs('manual')` | `E` |
| A-04 | Guida all'installazione / Installation guide | Apre la guida all'installazione | `app:open-docs('install')` | `E` |
| A-05 | Sicurezza e cifratura / Security and encryption | Apre il documento sicurezza | `app:open-docs('security')` | `E` |
| A-06 | Apri cartella dati / Open data folder | Apre la cartella dati | `app:open-data-dir` | `E` |
| A-07 | Apri cartella registro / Open log folder | Apre la cartella dei log | `app:open-log-dir` | `E` |
| A-08 | Avvisi di terze parti / Third-party notices (Componenti di sistema) | Apre gli avvisi di terze parti | `app:open-external('thirdParty')` | `E` |
| A-09 | Sicurezza e cifratura / Security and encryption (Componenti di sistema) | Apre il documento sicurezza | `app:open-docs('security')` | `E` |

---

## 9. Menu della barra delle applicazioni (tray, processo principale)

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| M-01 | Apri Siderale Drive / Open Siderale Drive | Mostra e porta in primo piano la finestra | `showWindow()` (main) | — |
| M-02 | Apri unità / Open drive | Apre `S:\` se montata, altrimenti la finestra | `shell.openPath` (main) | — |
| M-03 | Monta unità / Mount drive | Monta l'unità | `backend.mount()` (main) | — |
| M-04 | Smonta unità / Unmount drive | Smonta l'unità | `backend.unmount()` (main) | — |
| M-05 | Esci / Quit | Chiude l'app | `quitApp()` (main) | — |

---

## 10. Onboarding (primo avvio, se `onboarding.completed=false`)

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| O-01 | Salta introduzione / Skip introduction | Completa l'onboarding senza cifratura | `onboarding:complete(false)` | — |
| O-02 | Inizia / Get started | Passa al secondo passo | nessuna | — |
| O-03 | Passphrase (campo) | Inserisce la passphrase | nessuna | `E` |
| O-04 | Conferma passphrase (campo) | Conferma la passphrase | nessuna | `E` |
| O-05 | Attiva con una passphrase / Enable with a passphrase | Attiva la cifratura e passa al passo chiave di recupero | `security:enable(passphrase)` | `L`, `E` (troppo debole / non coincidono) |
| O-06 | Non ora / Not now | Completa senza cifratura | `onboarding:complete(false)` | — |
| O-07 | Esporta chiave di recupero / Export recovery key | Esporta la chiave di recupero | `security:export-recovery` | `E`, toast |
| O-08 | Inizia a usare Siderale Drive / Start using Siderale Drive | Chiude l'onboarding | `onboarding:complete(true)` | — |

---

## 11. Overlay e comportamenti trasversali

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| MO-01 | Chiudi / Close (X, sfondo, Esc) | Chiude qualunque modale | nessuna | — |
| MO-02 | Annulla / Cancel | Annulla il dialogo di conferma | nessuna | `C` |
| MO-03 | Conferma / Confirm (o azione specifica) | Conferma l'azione del dialogo | dipende dall'azione | `C`, `L` |
| MO-04 | Chiudi notifica / Dismiss notification | Chiude un toast | nessuna | auto-dismiss |
| MO-05 | Tooltip / Tooltips | Mostra descrizione del controllo al passaggio del mouse/focus | nessuna | non interattivo |
| MO-06 | Pannello dettagli | Pannello laterale apribile/chiudibile (Unità e Trasferimenti) | nessuna | `Esc` chiude; su finestre strette è un drawer |

---

## 12. Note tecniche per il collaudo

- **Aggiornamento automatico Unità (1.0.2):** eventi `drive` e `space` → debounce 300 ms (`src/renderer/lib/live-refresh.ts`) → ricarica silenziosa della cartella corrente + `drive:status`/`drive:space`; guardia di sequenza contro risposte obsolete; refresh su focus finestra e dopo monta/smonta. Il pulsante "Aggiorna" resta manuale. Misure finali: riga comparsa 5,4 s dopo copia in stile Explorer, rimozione 0,33 s.
- **`sync.check()` (1.0.2):** restituisce `{merged, generation, online}`. Se `online=false` mostra l'avviso con il messaggio tradotto di `E_NOT_AUTHENTICATED`; se `merged=true` toast di successo con la generazione; altrimenti toast informativo "nessuna modifica". Su build precedenti senza l'API viene mostrato l'avviso `E_NOT_SUPPORTED`. Verificato dal vivo su una sessione reale (toast e generazione).
- **Logout account (1.0.2):** I-37 nella sezione Account e G-18 nel menu account, entrambi con conferma danger ed e2e 7/7; comportamento: smonta `S:`, scollega/ferma lo store, chiama `auth.logOut` lato server (best effort), cancella la sessione locale, trasmette `logged_out` e riporta la UI ad accesso/QR; credenziali API, indice e impostazioni restano. Cablaggio verificato in demo isolata 4/4; il logout sull'account reale non è stato eseguito (consenso assente).
- **Spazio:** nessuna quota totale mostrata; capacità sempre `∞ Illimitato`; la space API restituisce `limitBytes: null`; la soglia di 50 GB è solo un promemoria di uso responsabile.
- **Chiave di recupero:** l'esportazione dall'app sbloccata non richiede la passphrase (chiave in memoria); con caveau bloccato serve prima lo sblocco. Testata 10/10 nel flusso cifratura/onboarding e 6/6 dopo riavvio con caveau bloccato.
- **Errori:** ogni comando che fallisce mostra un titolo che include l'operazione e un messaggio tradotto con suggerimento pratico; i codici restano visibili nel pannello dettagli dei trasferimenti e nel Registro.

---

## 13. Novità 1.1.0

Controlli e comportamenti aggiunti nella release 1.1.0. Le API indicate sono quelle previste dal contratto della release.

| ID | Etichetta IT / EN | Cosa fa | IPC / backend | Stati |
|---|---|---|---|---|
| D-23 | Elimina / Delete (riga file o cartella, menu della riga, pannello dettagli) | Elimina definitivamente il file/cartella selezionato | `drive.remove([path])` → `{removed, pending}` | `C` (conferma con nome e dimensione, avviso «definitiva»), `E`, toast |
| D-24 | Selezione multipla + Elimina / Multi-selection + Delete | Seleziona più elementi (`Ctrl`/`Shift`) ed elimina in una volta | `drive.remove(paths[])` → `{removed, pending}` | `C` (numero di elementi e dimensione totale), `E` |
| D-25 | Elimina / Delete (pannello dettagli) | Stessa azione dal pannello laterale del file/cartella | `drive.remove([path])` | `C`, `E` |
| D-26 | Banner eliminazione in sospeso / Pending deletion banner | Mostra il numero di eliminazioni in sospeso e l'ultimo errore; il retry è automatico e persistente (anche dopo un riavvio) | `drive.deletionState()` → `{pending, lastError}`; eventi di stato | visibile solo con `pending > 0`; `E`; il file è già sparito dall'unità |
| D-27 | Conferma eliminazione / Delete confirmation | Dialogo condiviso con Unità e Trasferimenti: nome/numero, dimensione, testo «eliminazione definitiva» | nessuna | `C`, `L` |
| T-15 | Colonna Azioni · Elimina / Actions column · Delete | Elimina un trasferimento completato, in corso o in coda (conferma; per quelli attivi annulla il trasferimento) | `transfers.delete(id)` | `C`, `E`, toast |
| I-39 | Cancella registro e cronologia / Clear log and history | Cancella registro locale e cronologia trasferimenti con conferma | `logs.clearAll()` | `C`, `E`, toast |
| AV-01 | Prompt passphrase all'avvio / Startup passphrase prompt | Se la cifratura è attiva e il caveau è bloccato, chiede la passphrase all'avvio prima di montare/leggere | `security.unlock(passphrase)` | modale bloccante finché non si sblocca o si annulla; `E` (passphrase errata) |
| I-23 (agg.) | Esporta chiave di recupero / Export recovery key | Apre la finestra di salvataggio nativa e salva la chiave **sul percorso scelto** (es. USB) con avviso offline; segnala l'eventuale vecchio file nella cartella dati e propone di rimuoverlo | `security.exportRecovery()` (dialogo nel main) → `{path}` o `null` | `C`, `L`, `E` (`E_VAULT_LOCKED`), toast con percorso |

**Note 1.1.0**

- L'eliminazione pulisce anche cache di lettura, staging e cronologia del file; le «tombe» dell'indice sono **anonime** (niente nome/dimensione/hash) e vengono ripulite dopo 7 giorni.
- Il registro è **anonimo** (niente nomi di file o percorsi); i vecchi log vengono eliminati al primo avvio.
- Nella build di produzione la sessione è solo DPAPI, senza fallback in chiaro.
- Lo stato «in sospeso» non blocca l'uso dell'unità: il file è già nascosto, la pulizia su Telegram prosegue in background con retry.
