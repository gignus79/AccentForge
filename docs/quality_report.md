# Qualità: test d'uso, usabilità e accessibilità

Questo documento dice che cosa viene verificato in automatico, con quali risultati, e che cosa
resta fuori. Tutti i numeri si rigenerano con i comandi in fondo.

## In breve

| Livello | Che cosa esercita | Test | Esito |
|---|---|---|---|
| Motore (`make test-py`) | G2P, scorer, golden test sulle registrazioni, API, conversazione, analytics, chiamate a Claude con trasporto finto | 168 | tutti verdi |
| Logica dell'interfaccia (`pnpm test`) | funzioni pure: testi, grafici, percorsi, tema, stato della conversazione, riconoscimento della voce rispetto al fondo (anche debole, e distinta dai clic di trackpad e tasti), livello audio, scelta del microfono | 106 | tutti verdi |
| Interfaccia nel browser, motore simulato (`make e2e`) | ogni schermata e ogni stato, in Chromium e in WebKit | 255 per browser, 510 in tutto | tutti verdi |
| Catena reale (`make e2e-real`) | interfaccia vera + motore vero + modelli veri, una voce sintetica al posto del microfono | 7 | tutti verdi |
| Shell Rust (`cargo test`) | scelta del motore da avviare, comando `uv`, primo avvio, messaggi di errore | 13 | tutti verdi |
| App impacchettata (`make build`, `make install`) | avvio reale di `AccentForge.app` come dal Finder, anche da `/Applications`; motore del pacchetto con l'ambiente del Finder | 15 controlli a mano | riusciti |

WebKit conta più di Chromium: la finestra dell'app è una WKWebView.

## Test d'uso (browser, motore simulato)

Il motore simulato (`apps/desktop/e2e/fixtures/mockEngine.ts`) risponde a tutte le chiamate REST e
al WebSocket della conversazione con dati deterministici; la guida ai suoni che serve è quella vera
(`guide.json`, rigenerata da `make contracts`). Una chiamata a un endpoint che il simulatore non
conosce fa fallire il test.

| Suite | Test | Flussi coperti |
|---|---|---|
| `drill.spec.ts` | 13 | primo tentativo con elenco "Da sistemare per primi"; consiglio per l'errore rilevato; coppie minime; nuovo tentativo con progresso, record e frase "a posto"; allenamento di una parola sola; ritmo e pause su richiesta; registrazione rifiutata; stop automatico sul silenzio; consigli senza chiave API; frasi proprie; sessione di recupero; frasi generate da Claude; guida ai suoni; accento e velocità |
| `conversation.spec.ts` | 10 | avviso senza chiave; turno scritto e turno parlato; correzioni e versione più naturale; dettaglio del turno; riepilogo e "Allena questi suoni"; ripresa e revisione; scenario libero; errori del turno; voce del partner; connessione caduta e ripristino; scrittura mentre il modello di trascrizione carica |
| `progress.spec.ts` | 12 | riepilogo; cambio periodo; grafico da tastiera e come tabella; valore al passaggio del puntatore; allenamento di un suono debole; guida del suono; cronologia con filtro, dettaglio, riascolto, "Riprova questa frase", paginazione; tentativi di una versione precedente del motore; stato vuoto; errore di caricamento |
| `settings.spec.ts` | 7 | salvataggio e annullamento; valore rifiutato; chiave API (mai mostrata a schermo); spesa del mese; eliminazione delle registrazioni con conferma; tema; ricaricamento dopo un errore |
| `home.spec.ts` | 11 | l'app si apre sulla Home e il logo ci riporta da ogni schermata, anche a finestra stretta; indirizzo sconosciuto; invito a iniziare per chi non ha ancora tentativi; riepilogo, andamento, suoni da rifinire e "Allenali ora"; controllo "Tutto pronto?" (chiave, microfono, modelli); errore di caricamento e nuovo tentativo; avviso della chiave API mancante: dove compare, come porta alle Impostazioni, come sparisce quando la chiave c'è o lo si nasconde |
| `microphone.spec.ts` | 12 | volume d'ingresso basso (la registrazione si ferma da sola e arriva al motore a livello normale); stanza rumorosa; nessun aumento per una voce già forte; nessuno parla (niente viene inviato, il messaggio nomina il microfono); ingresso senza segnale; scelta dell'ingresso, ricordata e usata dalla registrazione successiva; ingresso scelto ma scollegato; ingresso ritrovato per nome quando cambia identificativo; prova del microfono con livello, riascolto, segnale debole, permesso negato |
| `shell.spec.ts` | 7 | navigazione e titolo; link "Vai al contenuto"; tieni premuto Spazio per parlare; modelli in caricamento; scaricamento dei modelli con avanzamento; modello da ricaricare; motore non avviato |
| `smoke.spec.ts` | 1 | avvio e regole axe sulla schermata iniziale |

## Accessibilità e adattamento alla finestra

`accessibility.spec.ts` (182 test per browser) raggiunge 24 stati dell'app come farebbe una persona
e su ciascuno controlla:

| Controllo | Criterio WCAG 2.2 | Come |
|---|---|---|
| Regole automatiche axe, tema chiaro e tema scuro | A e AA verificabili in automatico (contrasto, nomi accessibili, ruoli, etichette, ARIA valido…) | 24 stati × 2 temi, zero violazioni |
| Nessuno scorrimento orizzontale a 320, 390, 820 e 1280 px | 1.4.10 Reflow | 24 stati × 4 larghezze |
| Zoom al 200% | 1.4.4 | risultato dell'allenamento ancora completo e usabile |
| Bersagli di almeno 24 × 24 px | 2.5.8 | tutti i controlli visibili dei 24 stati |
| Uso da sola tastiera | 2.1.1, 2.1.2, 2.4.3 | un giro completo di correzione senza mouse; ordine del Tab; il logo che apre la Home; scelta e prova del microfono; finestre modali che trattengono il focus e lo restituiscono; gruppi radio con le frecce; turno di conversazione scritto e inviato |
| Focus sempre visibile | 2.4.7 | contorno di almeno 2 px su ogni controllo raggiunto |
| Stato mai affidato al solo colore | 1.4.1 | ogni parola dice "bene", "quasi" o "da rivedere" nel nome accessibile; legenda testuale |
| Lingua delle parti | 3.1.1, 3.1.2 | interfaccia `it`, frasi inglesi marcate `en` |
| Messaggi di stato annunciati | 4.1.3 | registrazione avviata, punteggio, errori nella regione live |
| Movimento ridotto | 2.3.3 | con "riduci movimento" nessuna animazione o transizione attiva |

Gli stati sono: home (senza tentativi e con l'avviso della chiave, con uno storico), allenamento
(pronto, in registrazione, risultato con consigli, parola singola, tentativo rifiutato, nessuno ha
parlato), scelta della frase, guida ai suoni, modelli da scaricare, conversazione
(scelta dello scenario, senza chiave, dal vivo con un turno valutato, dettaglio del turno,
riepilogo), progressi (pieni, dettaglio di un tentativo, vuoti), impostazioni (con l'eliminazione
delle registrazioni, microfono scelto e provato, prova in corso, segnale debole), motore non avviato.

I grafici dei progressi sono leggibili senza vista e senza mouse: ogni grafico è uno slider che si
percorre con le frecce ("12 dic: 74 su 100, 3 tentativi") e ha sempre gli stessi dati in tabella.

## Catena reale

`make e2e-real` avvia il motore vero con una cartella dati temporanea, apre l'interfaccia e usa come
microfono le registrazioni sintetiche dei golden test (voce Kokoro). Nessuna rete e nessuna chiave:
il motore di prova non legge il Portachiavi (`PYTHON_KEYRING_BACKEND` nullo), quindi una chiave
salvata per l'app vera non viene né usata né addebitata.

| Prova | Risultato osservato |
|---|---|
| Lettura corretta di "I think three things are worth thinking about." | 84 su 100 (soglia verde: 70); voce modello e riascolto funzionanti |
| Stessa voce, ogni TH detta come T | 53 su 100; "three: TH sorda /θ/ di think, atteso /θ/, rilevato /t/" in cima all'elenco, con il consiglio corrispondente della guida |
| Ritmo e pause | parole al minuto misurate dalla trascrizione locale |
| Progressi e cronologia | i tre tentativi in elenco, la TH come suono più debole con la confusione rilevata, registrazione riascoltabile |
| Home | i tre tentativi tra gli ultimi, la TH tra i suoni da rifinire, "Da fare" accanto a Claude, modelli pronti |
| Stessa lettura corretta con la voce 40 dB più bassa (picco a −45,5 dBFS, sotto la soglia di −35 del motore) e un leggero rumore di fondo | la registrazione si ferma da sola e il punteggio resta entro 5 punti da quello a volume normale; prima di questa correzione il tentativo veniva rifiutato con "Non ti ho sentito" |
| Conversazione senza chiave API | rifiutata con un messaggio chiaro, il resto dell'app resta utilizzabile |

## App impacchettata

`make build` produce `AccentForge.app` (non firmata) con i sorgenti del motore al suo interno;
`make install` la copia in `/Applications`. Verifiche fatte a mano su questo Mac, sempre con una
cartella dati di prova (`ACCENTFORGE_DATA_DIR`), mai con quella vera:

| Prova | Risultato osservato |
|---|---|
| Primo avvio | `uv` crea l'ambiente del motore in `~/Library/Application Support/app.accentforge.desktop/engine` (1,4 GB); con la cache di `uv` già piena ci mette circa 45 secondi, su un Mac nuovo deve scaricare tutto |
| Avvio come dal Finder (`open`, senza il `PATH` del terminale) | la finestra trova `uv` nei percorsi di installazione abituali, il motore parte e risponde in meno di 10 secondi, i tre modelli sono pronti dopo circa 15 |
| Finestra | la schermata di allenamento compare nella finestra vera, con i modelli caricati e le frasi del motore |
| Avvio da `/Applications` | stesso pacchetto, stesso esito: motore avviato, modelli pronti, interfaccia collegata al motore |
| Motore del pacchetto con l'ambiente del Finder, 15 controlli | richiesta senza token rifiutata; modelli caricati e niente da scaricare; frasi, guida ai suoni, impostazioni; voce modello americana e britannica; un tentativo valutato (83,6 su 100 sulla lettura sintetica); ritmo dalla trascrizione locale; storico; senza chiave, consigli e conversazione rispondono "chiave mancante" con un messaggio chiaro |
| Database di una versione precedente | una copia del database alla revisione 0002 viene portata alla 0003 all'avvio, senza errori |
| Portachiavi | con l'ambiente del Finder il motore salva, rilegge ed elimina un valore di prova in una voce separata del Portachiavi di macOS |
| Chiusura | chiusa l'app, il processo del motore termina da solo |
| App spostata in un'altra cartella | riparte: `uv` ricollega l'ambiente in pochi millisecondi |
| Pacchetto | nessun file scritto dentro l'app; nessun percorso della macchina di build nel binario |

Non verificato nell'app impacchettata: la richiesta del permesso per il microfono (va accettata da
chi usa il Mac), una registrazione dal microfono vero, la chiave inserita dalla schermata
Impostazioni, il primo avvio su un Mac senza cache e senza Python. `espeak-ng` e `uv` sono stati
trovati perché installati con Homebrew in `/opt/homebrew`.

L'app non ha account, registrazione o accesso: non c'è una fase di login da verificare. La fase
d'ingresso è il primo avvio (installazione dell'ambiente, caricamento o scaricamento dei modelli) e,
per chi usa Claude, l'inserimento della chiave nelle Impostazioni.

## Difetti trovati da questi test e corretti

- La riga di stato della conversazione metteva un `<div>` dentro un `<p>` (HTML non valido).
- A 320 px l'elenco dei passaggi dell'allenamento usciva dalla finestra di 22 px.
- Le tabelle scorrevoli dei grafici non erano raggiungibili da tastiera.
- Nel grafico del punteggio l'etichetta della soglia "quasi" finiva sopra la linea dei dati: ora le
  etichette si mettono dal lato in cui la linea lascia spazio.
- "Primo tentativo su questa frase" compariva anche quando esisteva un record di una sessione
  precedente: ora dice "Primo tentativo di questa sessione".
- Nelle schede dei suoni un separatore andava a capo da solo.
- **Microfono con volume d'ingresso basso** (trovato usando l'app installata, volume d'ingresso del
  Mac al 26%): le soglie fisse scartavano la voce ("Non ti ho sentito") e non fermavano la
  registrazione. Ora la voce si riconosce rispetto al rumore di fondo della registrazione stessa e
  l'audio viene portato a un livello normale prima dell'invio al motore, che resta invariato. La
  voce inizia dove supera nettamente il fondo (12 dB) e viene seguita nelle parti più deboli
  (6 dB); un colpo isolato più breve di 150 ms, come il clic del trackpad, non conta come voce.
- Il pulsante rosso ("Ferma la prova", "Elimina") perdeva contrasto al passaggio del puntatore:
  ora scurisce invece di diventare trasparente.
- Nella Home due link erano alti 20 px, sotto i 24 richiesti.
- Il pulsante "Prova il microfono" perdeva il focus da tastiera alla fine della prova.

## Che cosa questi test non dicono

- **Nessuna prova con persone.** L'usabilità è verificata su flussi e regole, non osservando utenti:
  tempi, comprensione dei consigli e motivazione vanno misurati con chi usa l'app.
- **Nessuna prova con VoiceOver reale.** I controlli riguardano l'albero di accessibilità e le regole
  axe; una lettura completa con lo screen reader resta da fare a mano. Axe copre solo una parte dei
  criteri WCAG.
- **Funzioni di Claude verificate solo con risposte simulate** (consigli, frasi generate,
  conversazione, riepilogo): durante lo sviluppo non era disponibile una chiave API. Il codice che
  chiama Claude è coperto dai test del motore con un trasporto HTTP finto.
- **La finestra Tauri non è pilotata dai test**: WebKit di Playwright è lo stesso motore di
  rendering della WKWebView ma non la stessa applicazione. L'avvio dell'app vera è stato provato a
  mano (sezione "App impacchettata"); il permesso del microfono e l'inserimento della chiave dalla
  finestra vera restano da provare.
- **Microfono vero non automatizzato**: nella catena reale la voce è sintetica, anche quando è
  abbassata e sporcata di rumore; con voci reali valgono i limiti dello scorer descritti in
  `phase0_decision.md`. La correzione per il volume d'ingresso basso è stata provata così e con un
  microfono simulato nei due browser, non ancora con una voce vera nella finestra dell'app: per
  questo le Impostazioni hanno la prova del microfono, che mostra livello e ingresso in uso.

## Come rieseguire

```
make lint          # ruff, pyright, tsc, eslint, clippy
make test          # motore, logica dell'interfaccia, shell Rust
make e2e           # interfaccia nel browser, Chromium e WebKit (prima volta: pnpm exec playwright install)
make e2e-real      # catena reale; servono i modelli nella cache di Hugging Face
make screenshots   # schermate di riferimento in marketing/screenshots
make build         # AccentForge.app non firmata
```
