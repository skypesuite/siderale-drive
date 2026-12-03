# Prova guidata su due PC — Siderale Drive 1.1.0 (portable)

Questa guida serve a verificare il comportamento multi-PC di Siderale Drive usando **il PC principale di Ismaele e il Surface**, con la **versione portable 1.1.0** sul secondo PC. È una prova manuale da eseguire in ordine, senza fretta, annotando i risultati.

> **Stato della prova.** Questa prova su due PC **non è ancora stata eseguita**: manca il consenso del proprietario all'uso del Surface e dell'account reale sul secondo dispositivo. Il documento è quindi una **guida pronta da eseguire**, non un verbale di collaudo. Non sono disponibili numeri di propagazione reali tra due PC: i valori attesi derivano dal polling dell'indice (~60 s) e vanno misurati durante la prova.

> **Regole di sicurezza della prova**
> - Usa **lo stesso account Telegram** sui due PC (è il presupposto del test).
> - Non caricare dati personali: crea solo una cartella di collaudo dedicata (es. `Collaudo-1.1.0`) e file di prova piccoli. Eventuali file di test devono restare **solo** nei canali privati di Siderale Drive, mai in altri servizi o cartelle condivise.
> - Non fare logout sul PC principale: la sessione del Surface va rimossa **solo dal Surface** con **Impostazioni → Account → Esci dall'account Telegram (o il menu account in basso a sinistra)**, come spiegato al punto 9.
> - Se la cifratura è attiva, assicurati di avere già esportato la chiave di recupero: serve la stessa passphrase/caveau su entrambi i PC.
> - Se qualcosa non funziona, **non cancellare dati**: annota l'ora, lo screenshot e il Registro (pagina Registro → Esporta).

## Prerequisiti

1. **PC principale**: Siderale Drive 1.1.0 installato, account Telegram già collegato, unità `S:` montata e funzionante.
2. **Surface**: Windows 10/11 64 bit, connessione internet, **WinFsp installato** (o disponibile per l'installazione con consenso UAC).
3. **File portable**: `Siderale-Drive-Portable-1.1.0.exe` copiato sul Surface (es. Desktop o chiavetta). La versione portable **salva i dati in una cartella `SideraleDriveData` accanto all'eseguibile**: non serve installare nulla, ma quella cartella contiene sessione, indice, cache e log del Surface.
4. **Stessa lettera di unità** sui due PC: `S:` (o un'altra lettera scelta, purché identica; la lettera è solo locale, ma usarla uguale evita confusione nei percorsi).
5. Hash del file portable confrontato con `SHA256SUMS.txt` (se disponibile).
6. **Stessa versione** 1.1.0 su entrambi i PC.

## Procedura

### 1. Preparazione del PC principale

1. Monta `S:` e apri la cartella radice dell'unità.
2. Crea una cartella di prova: `S:\Collaudo-1.1.0`.
3. Copia dentro **un file piccolo** (es. `prova-principale.txt` con poche righe) e annota l'ora esatta della copia.
4. Verifica nella pagina **Unità** che la riga compaia entro pochi secondi (nella 1.1.0 l'elenco si aggiorna in tempo reale: attesa tipica misurata **~5,4 s** per il write-back di rclone).
5. Lascia il PC principale acceso e connesso durante tutta la prova.

### 2. Primo avvio del portable sul Surface

1. Doppio clic su `Siderale-Drive-Portable-1.1.0.exe`.
2. Se Windows SmartScreen avvisa, verifica l'hash e scegli **Ulteriori informazioni → Esegui comunque** solo per il file ufficiale.
3. Scegli la lingua.
4. Se compare l'avviso «API di Telegram non configurata», premi **Inserisci credenziali API** e inserisci `api_id`/`api_hash` (oppure usa la build con chiave inclusa). Le credenziali restano cifrate con DPAPI nella cartella `SideraleDriveData` accanto all'eseguibile.
5. Se WinFsp non è installato, apri la pagina **Unità** e premi **Installa componente**, poi conferma UAC.

### 3. Secondo accesso con QR

1. Nella schermata di accesso del Surface scegli **QR code**.
2. Sul telefono: Telegram → **Impostazioni → Dispositivi → Collega dispositivo desktop**, inquadra il codice del Surface.
3. Conferma sul telefono. Se l'account ha la verifica in due passaggi, inserisci la password sul Surface.
4. Attendi lo stato **Connesso** e verifica in Telegram → Dispositivi che compaiano **due sessioni** (PC principale e Surface).
5. Non fare logout su nessuno dei due PC.

### 4. Montaggio e primo allineamento

1. Sul Surface apri **Unità**, imposta la lettera `S:` se diversa e premi **Monta**.
2. Attendi che l'unità compaia e che il canale `Siderale Drive` venga riconosciuto/creato.
3. Apri `S:\Collaudo-1.1.0`: il file `prova-principale.txt` dovrebbe arrivare entro **circa 60 secondi** (polling dell'indice). Annota l'ora di comparsa e il tempo trascorso.
4. Se non compare, vai su **Sincronizzazione** e premi **Cerca modifiche ora**: deve riportare l'esito (modifiche unite con generazione oppure nessuna modifica). Se sei offline, deve mostrare un avviso senza crash.

### 5. Propagazione inversa (Surface → PC principale)

1. Sul Surface, dentro `S:\Collaudo-1.1.0`, crea `prova-surface.txt` (poche righe) e annota l'ora.
2. Sul PC principale, apri la pagina Unità e attendi l'aggiornamento automatico: il file dovrebbe comparire entro **circa 60 secondi**.
3. Se serve, sul PC principale usa **Sincronizzazione → Cerca modifiche ora** e verifica che riporti la nuova generazione.
4. Annota entrambi i tempi (Surface→PC e l'eventuale uso di «Cerca modifiche ora»).

### 6. Conflitto con lo stesso nome (nessuna perdita di dati)

1. Assicurati che entrambi i PC siano sincronizzati (passi 4 e 5).
2. Sul PC principale crea `S:\Collaudo-1.1.0\conflitto.txt` con il testo `versione-principale`.
3. **Prima** che il Surface riceva la modifica (entro pochi secondi), sul Surface crea `S:\Collaudo-1.1.0\conflitto.txt` con il testo `versione-surface`.
4. Attendi ~60 secondi e poi, su entrambi i PC, usa **Cerca modifiche ora** se necessario.
5. Verifica che **entrambe le copie esistano**: una manterrà il nome `conflitto.txt`, l'altra sarà rinominata con il suffisso `(conflitto AAAA-MM-GG)`. Nessuna delle due deve essere cancellata.
6. Apri le due copie e verifica che i contenuti siano quelli attesi.

### 7. Aggiornamento automatico e cancellazioni

1. Sul Surface rinomina un file di prova (`F2`) e attendi/forza la sincronizzazione.
2. Sul PC principale verifica che il nuovo nome compaia e che il vecchio sparisca (attesa tipica: pochi secondi per la lista, ~60 s per l'indice tra PC).
3. Sul Surface elimina un file di prova e verifica che sparisca anche sull'altro PC. Ricorda: **l'eliminazione è definitiva** (nessun cestino) e cancella anche i messaggi Telegram del file.
4. Se compare lo stato **in sospeso** (rete instabile o flood-wait), annota il banner con il numero di eliminazioni e l'ultimo errore: il file deve sparire comunque dall'unità e l'app ritenta da sola. Quando la connessione torna, verifica che la pulizia si completi.

### 8. Prova «Cerca modifiche ora» offline

1. Sul Surface disattiva la rete (Wi-Fi/ethernet).
2. Vai su **Sincronizzazione → Cerca modifiche ora**: deve mostrare un avviso offline (non deve andare in crash e non deve cancellare nulla).
3. Riattiva la rete, attendi la riconnessione (stato **Connesso**) e premi di nuovo **Cerca modifiche ora**: deve funzionare.
4. Annota l'esito e il messaggio mostrato.

### 9. Rimozione sicura della seconda sessione (Surface)

L'obiettivo è rimuovere la sessione del Surface **senza toccare quella del PC principale**. La 1.1.0 espone il logout anche nell'interfaccia:

1. Sul Surface apri **Impostazioni → Account** (o il menu account in basso a sinistra).
2. Clicca **Esci dall'account Telegram** e conferma nella finestra di dialogo (azione distruttiva con conferma).
3. Comportamento atteso: l'unità `S:` viene smontata, l'archivio Telegram viene scollegato, viene chiamato il logout lato server (best effort), la sessione locale viene cancellata e l'app torna alla schermata di accesso (QR). **Credenziali API, indice e impostazioni restano salvati.**
4. Chiudi l'app portable sul Surface.
5. Verifica dal telefono (Telegram → **Impostazioni → Dispositivi**) che la sessione del Surface sia sparita e che quella del **PC principale sia ancora attiva**.
6. Solo dopo aver verificato la revoca, puoi eliminare l'eseguibile portable e la cartella `SideraleDriveData` accanto ad esso (contiene sessione, indice, cache, log e staging del Surface). Non toccare i dati del PC principale in `%APPDATA%\Siderale Drive`.
7. Non fare logout sul PC principale: la sua sessione deve restare valida.

> **Fallback.** Se l'app sul Surface non fosse avviabile o il logout dall'interfaccia fallisse, **non limitarti a chiudere l'app** (chiudere o uscire non revoca la sessione lato server): dal telefono apri Telegram → **Impostazioni → Dispositivi**, individua la sessione del Surface e scegli **Termina sessione**. Poi elimina i dati locali del Surface come al punto 6.

### 10. Pulizia dei dati di prova

1. Su un PC, elimina i file e la cartella `S:\Collaudo-1.1.0` (la cancellazione propaga all'altro PC e cancella i messaggi Telegram corrispondenti).
2. Attendi la propagazione e verifica che la cartella non ci sia più su entrambi i PC.
3. Non cancellare il canale `Siderale Drive` se contiene dati reali; elimina solo i file di collaudo.
4. Se durante la prova hai creato un canale dedicato per una cartella di test, verifica che resti vuoto e, se lo hai creato apposta per il test, eliminalo dall'app Telegram solo dopo aver svuotato i file.

### 11. Registrare l'esito

Per la relazione finale annota:

- ora di inizio/fine, versione (1.1.0) e lettera di unità su entrambi i PC;
- tempi di propagazione PC→Surface e Surface→PC (passi 4–5);
- esito di «Cerca modifiche ora» (normale e offline);
- esito dell'eliminazione, compreso l'eventuale stato **in sospeso** e il completamento del retry;
- esito del conflitto: nomi finali delle due copie e contenuti verificati;
- esito della rimozione sessione: hai usato **Esci dall'account**? La schermata è tornata all'accesso/QR? La sessione del Surface è sparita dal telefono? il PC principale è rimasto connesso?
- eventuali errori: messaggio tradotto, codice, ora, screenshot e Registro esportato.

Se tutto va a buon fine, la prova su due PC è completata. Se qualcosa non torna, conserva il Registro del Surface **prima** di eliminare `SideraleDriveData` e riporta i dettagli al proprietario.
