# Siderale Drive 1.1.0 — Test report

**Release:** 1.1.0 (Windows 10/11 x64) · **Date:** 2026-12-03
**Italiano:** [più sotto](#italiano)

This report summarises how 1.1.0 was verified. It reports only what was actually run.

## 1. Automated tests

| Suite | Result |
| --- | --- |
| TypeScript typecheck | PASS |
| Unit / integration (`node scripts/test.mjs`) | **162 / 162 PASS** |
| Mount / WebDAV (`node scripts/test-mount.mjs`) | **105 / 105 PASS** |
| Drive self-test (`node scripts/drive-selftest.mjs`) | PASS |
| End-to-end deletion and privacy, isolated `--local-test` instance | **22 / 22 PASS** |
| Encryption unlock prompt, isolated `--local-test` instance | **5 / 5 PASS** |
| No plaintext-session fallback in the production bundle (`node scripts/verify-no-plaintext.mjs`) | PASS |

The end-to-end run covers: deleting a single file from the Drive page, a folder with its contents, a multi-selection, a completed transfer, an in-progress transfer (cancel and delete), `DELETE` from File Explorer on `S:`, logs without file names, anonymous tombstones, staging cleanup and "Clear log and history".

## 2. Real-account test

Performed by the owner on his own account, using the existing session (no new sign-in, no QR code, no second session), only on the Siderale Drive channel, with encryption off.

- Uploaded: 3 random test files of 1 MiB each (**3 MB in total**).
- Deleted: one from the Drive page, one from the Transfers page, one from File Explorer.
- Telegram channel: 1 message before the test, 4 after the upload, 2 after the deletion (the remaining messages are the drive index). None of the test files is left.
- Final state: active index empty, anonymous tombstones only, staging empty, history and log without file names.

## 3. Real-world speed

Speeds shown in the presentation video come from the simulated test backend. With real Telegram the owner measured **about 1–1.7 MB/s** (a 2.2 GB file took about 20 minutes). Actual speed depends on your connection and on Telegram's servers; it is not guaranteed.

## 4. Release files

| File | SHA-256 |
| --- | --- |
| `Siderale-Drive-Setup-1.1.0.exe` | `38ce4e3744bbaeb35dc9bd053ee3c9d73990dd74e73659e83cfbb2bef6c56f76` |
| `Siderale-Drive-Portable-1.1.0.exe` | `76a393ab3a720c58f63f05a417f15de51d808662eff27c1449533bcd6c12e935` |

The hash of the setup file was re-checked independently during review. Hashes are also published as `SHA256SUMS.txt` in the GitHub release.

## 5. Known issues and limits

1. **Test files inside the 1.1.0 package.** The `app.asar` of the 1.1.0 build contains a `dist/tests-deletion` folder with 3 compiled test files. They are not loaded by the app and contain no data or secrets; they will be removed from the next build.
2. **Encryption** was verified only in the isolated `--local-test` instance, not on a real account.
3. **Two PCs:** not tested on a real second PC; covered by automated two-index tests and by the guide [PROVA_DUE_PC.md](PROVA_DUE_PC.md).
4. **Telegram test DC:** sign-in with the reserved test numbers is refused by the server (`PHONE_CODE_INVALID`); this is not an app defect.
5. **Secure erase:** overwriting local staging is best-effort on SSD/NTFS; encryption is the real protection.
6. **Server-side retention** of deleted data is decided by Telegram and cannot be verified by the app.
7. **Unsigned binaries:** Windows SmartScreen shows a warning at first launch.

---

## Italiano

Questo report riassume come è stata verificata la 1.1.0. Riporta solo ciò che è stato davvero eseguito.

### 1. Test automatici

| Suite | Esito |
| --- | --- |
| Typecheck TypeScript | PASS |
| Unit / integration | **162 / 162 PASS** |
| Mount / WebDAV | **105 / 105 PASS** |
| Self-test del disco | PASS |
| End-to-end eliminazione e privacy, istanza isolata `--local-test` | **22 / 22 PASS** |
| Richiesta di sblocco della cifratura, istanza isolata `--local-test` | **5 / 5 PASS** |
| Nessun fallback di sessione in chiaro nel pacchetto di produzione | PASS |

### 2. Prova sull'account reale

Eseguita dal proprietario sul proprio account, con la sessione già attiva (nessun nuovo accesso, nessun QR, nessuna seconda sessione), solo sul canale di Siderale Drive e con la cifratura spenta.

- Caricati 3 file di prova casuali da 1 MiB (**3 MB in totale**).
- Eliminati: uno dalla pagina Unità, uno da Trasferimenti, uno da Esplora file.
- Canale Telegram: 1 messaggio prima, 4 dopo il caricamento, 2 dopo l'eliminazione (i messaggi rimasti sono l'indice dell'unità). Nessun file di prova rimasto.
- Stato finale: indice attivo vuoto, solo tombstone anonime, staging vuoto, cronologia e registro senza nomi di file.

### 3. Velocità reale

Le velocità mostrate nel video di presentazione vengono dal backend di prova simulato. Con Telegram reale il proprietario ha misurato **circa 1–1,7 MB/s** (un file da 2,2 GB in circa 20 minuti). La velocità effettiva dipende dalla tua connessione e dai server di Telegram; non è garantita.

### 4. File della release

Gli hash SHA-256 sono nella tabella della sezione 4 inglese e nel file `SHA256SUMS.txt` della release GitHub.

### 5. Problemi noti e limiti

1. **File di test dentro il pacchetto 1.1.0:** l'`app.asar` contiene la cartella `dist/tests-deletion` con 3 file di test compilati. L'app non li carica e non contengono dati né segreti; verranno tolti dalla prossima build.
2. **Cifratura** verificata solo nell'istanza isolata `--local-test`, non su un account reale.
3. **Due PC:** non provato su un secondo PC reale; coperto da test automatici e dalla guida [PROVA_DUE_PC.md](PROVA_DUE_PC.md).
4. **Test DC di Telegram:** l'accesso con i numeri di prova riservati viene rifiutato dal server; non è un difetto dell'app.
5. **Cancellazione sicura:** la sovrascrittura dello staging locale è "best effort" su SSD/NTFS; la vera protezione è la cifratura.
6. **Conservazione sui server:** cosa Telegram conserva dopo l'eliminazione lo decide Telegram e il programma non può verificarlo.
7. **Eseguibili non firmati:** al primo avvio Windows SmartScreen mostra un avviso.
