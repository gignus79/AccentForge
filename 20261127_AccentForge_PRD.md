# PRD: AccentForge, Desktop App per Pronuncia e Fluenza Inglese (Claude API + ML locale)

**Versione:** 2.0 (2026-11-27), revisione della v1 `PRD Desktop App per Pronuncia e Fluen.md`
**Destinatario principale:** Claude Code (sviluppo incrementale, una fase alla volta)

---

## 0. Decisioni vincolanti (leggere prima di scrivere codice)

La v1 lasciava aperte scelte che Claude Code non deve indovinare. Queste sono fissate:

| Area | Decisione | Motivo |
|---|---|---|
| Shell desktop | **Tauri 2** + React + TypeScript (strict) + Vite + Tailwind | Tutto il lavoro pesante è in Python: Electron aggiungerebbe Chromium (~150 MB) senza benefici. |
| Backend locale | **Python 3.12 + FastAPI + uvicorn**, dipendenze gestite con **uv** | Unico proprietario di modelli ML, DB e chiamate a Claude. |
| Registrazione audio | **Nella UI** (`getUserMedia` + `AudioWorklet`), invio di WAV PCM 16 kHz mono 16-bit al backend | Un solo prompt di permesso microfono (dell'app), waveform live nativa, nessun problema di permessi TCC sul processo figlio. |
| Playback | Nella UI (Web Audio) | A/B immediato senza round-trip. |
| Database | **SQLite** via SQLModel/SQLAlchemy + Alembic, **solo nel backend** | La UI non tocca mai il DB. Niente Drizzle/Prisma. |
| Claude | SDK ufficiale `anthropic` (Python), chiamato **dal backend** | La chiave non transita mai nel frontend. |
| API key | macOS Keychain tramite libreria `keyring` | Mai in file in chiaro, `.env` o log. |
| Comunicazione UI↔backend | REST JSON + WebSocket per lo streaming | Bind su `127.0.0.1`, porta casuale, token di sessione. |
| Contratti tipizzati | Pydantic è la fonte di verità; tipi TS generati dall'OpenAPI di FastAPI (`openapi-typescript`) | Una sola definizione, nessuna deriva tra Python e TS. |
| Lingua | UI e spiegazioni in italiano (configurabile), contenuti di allenamento in inglese | Le istruzioni articolatorie "rispetto all'italiano" rendono meglio in italiano. |

---

## 1. Obiettivo del Prodotto e Target

Applicazione desktop nativa per **macOS (Apple Silicon M3)** per utenti italiani madrelingua di livello intermedio (*"scrivo bene, parlo male"*) che vogliono migliorare pronuncia, fluenza e naturalezza nell'orale, scegliendo tra **Inglese Americano (en-US)** e **Inglese Britannico (en-GB)**.

L'app usa l'**API di Claude** (credito API dell'utente) per coaching, correzione grammaticale e generazione di esercizi, combinata con una **pipeline audio 100% locale** per trascrizione, analisi fonetica e sintesi vocale.

Architettura modulare fin dall'inizio, per poter evolvere verso una distribuzione commerciale senza riscrivere il core (vedi §9 Licenze: è il vincolo più concreto su questa strada).

### 1.1 Principio guida
**Claude non sente l'audio.** L'API di Claude accetta testo, immagini e documenti, non audio. Ogni giudizio sulla pronuncia deve quindi provenire dal **motore fonetico locale**; Claude riceve solo dati testuali (testo atteso, trascrizione, punteggi, fonemi atteso/rilevato, metriche di fluenza) e li trasforma in coaching. Il prompt deve vietare a Claude di inventare errori di pronuncia non presenti nei dati.

### 1.2 Non-obiettivi (fuori scope)
- Windows, Linux, mobile, web.
- Account, cloud sync, multi-utente, backend remoto (fino alla Fase 4).
- Barge-in (interrompere l'AI mentre parla) e conversazione full-duplex.
- Valutazione automatica di intonazione e accento di parola (word stress) nell'MVP.
- Inglesi diversi da en-US / en-GB.

### 1.3 Assunzioni da verificare
- RAM del Mac: **[DA VERIFICARE]**. Con 16 GB i modelli indicati stanno comodi; con 8 GB servono modelli più piccoli (vedi §3.8).
- Bundle id e nome definitivo: **[DA VERIFICARE]** (proposta: `com.giorgiolovecchio.accentforge`).

---

## 2. Architettura

```
┌──────────────────────────── Tauri 2 app ────────────────────────────┐
│  WebView: React + TS                                                 │
│   - registrazione (AudioWorklet → WAV 16k mono)                      │
│   - waveform, color-coding, drawer correzioni, dashboard             │
│   - playback A/B                                                      │
│  Rust shell: avvia/termina il backend, passa porta+token alla UI     │
└───────────────┬──────────────────────────────────────────────────────┘
                │ REST + WebSocket (127.0.0.1:<porta casuale>, token)
┌───────────────▼──────────── engine (Python, FastAPI) ────────────────┐
│  api/        router HTTP/WS                                          │
│  asr/        mlx-whisper                                             │
│  phonetics/  G2P (interfaccia) + modello acustico + scoring          │
│  fluency/    metriche da timestamp                                   │
│  tts/        Kokoro + cache su disco                                 │
│  llm/        client Claude, prompt, schemi, contabilità costi        │
│  db/         SQLModel + Alembic                                      │
│  core/       config, logging, download/gestione modelli, coda job    │
└──────────────────────────────────────────────────────────────────────┘
```

### 2.1 Struttura repository
```
accentforge/
  apps/desktop/            # Tauri 2 + React
    src/
    src-tauri/
  services/engine/         # Python
    engine/{api,asr,phonetics,fluency,tts,llm,db,core}/
    tests/
      fixtures/audio/      # WAV di test (golden)
    pyproject.toml
  packages/contracts/      # tipi TS generati dall'OpenAPI
  scripts/                 # spike, calibrazione, utility
  docs/
  CLAUDE.md                # comandi e convenzioni (creato in Fase 0)
  Makefile                 # make dev | test | lint | types
```

### 2.2 Ciclo di vita del backend
- In sviluppo Tauri avvia `uv run engine --port 0`. Il backend sceglie una porta libera, genera un token e stampa su stdout una riga `ENGINE_READY port=<n> token=<t>`; Rust la legge e la passa alla WebView.
- Ogni richiesta porta l'header `X-Engine-Token`. CORS ristretto all'origine Tauri.
- `GET /health` indica stato dei modelli (`not_downloaded | loading | ready | error`).
- Chiusura app → terminazione del processo figlio (anche in caso di crash della UI: il backend si chiude se il parent muore).
- Inferenze ML serializzate in una coda (un job pesante alla volta) ed eseguite fuori dall'event loop: la UI non si blocca mai.
- Packaging standalone del Python: **solo in Fase 4**.

---

## 3. Pipeline audio e motore fonetico (il cuore del prodotto)

### 3.1 Formato audio
WAV PCM 16-bit, 16 kHz, mono. Durata massima: 15 s nel drill, 30 s per turno in conversazione. Normalizzazione volume e trim dei silenzi iniziali/finali lato backend.

### 3.2 Trascrizione (ASR)
- `mlx-whisper` con `large-v3-turbo`, **`language="en"` forzato** (con parlanti italiani l'auto-detect può sbagliare lingua), `word_timestamps=True`.
- **Avvertenza:** Whisper tende a "correggere" la pronuncia sbagliata restituendo la parola giusta. Per questo **nel drill la trascrizione non è la base del punteggio**: serve solo a rilevare parole omesse o sostituite e a calcolare le metriche di fluenza. Il punteggio viene dall'allineamento acustico contro il testo atteso (§3.5).
- In conversazione la trascrizione è il testo dell'utente; il testo "atteso" per lo scoring fonetico è la trascrizione stessa.

### 3.3 G2P (testo → fonemi attesi)
- Interfaccia obbligatoria: `G2P.phonemize(text: str, accent: Literal["en-US","en-GB"]) -> list[WordPhones]` (parola + lista fonemi IPA).
- Implementazione di default: `phonemizer` + `espeak-ng` (voci `en-us` / `en-gb`), preservando i confini di parola.
- Tabella di normalizzazione dai simboli espeak al vocabolario del modello acustico (dittonghi e affricate come token unici: `aɪ`, `oʊ`, `tʃ`, `dʒ`...; gestione di `ː` e degli accenti). Coperta da test unitari.
- L'interfaccia esiste perché il backend GPL potrebbe dover essere sostituito (§9).

### 3.4 Modello acustico
- Candidato: `facebook/wav2vec2-lv-60-espeak-cv-ft` (CTC su fonemi in stile espeak). **[Da validare in Fase 0]**.
- PyTorch su MPS, fallback CPU automatico.
- Alternative se lo spike fallisce: modelli wav2vec2/HuBERT fine-tuned su parlato non nativo (es. dataset L2-ARCTIC, speechocean762) **[DA VERIFICARE disponibilità e licenze]**.

### 3.5 Algoritmo di scoring (GOP su CTC)
1. `emissions = log_softmax(model(wav))` (frame da ~20 ms).
2. **Forced alignment** della sequenza di fonemi attesi sulle emissioni (`torchaudio.functional.forced_align`) → segmento temporale per ogni fonema e ogni parola.
3. **Score fonema** (Goodness of Pronunciation): media della log-posterior del fonema atteso sui frame del suo segmento, confrontata con quella del miglior concorrente. Mappata su 0–100.
4. **Fonema rilevato:** il token non-blank più probabile nel segmento (mostrato nel dettaglio "atteso vs rilevato").
5. **Inserzioni e omissioni:** il forced alignment non le vede. Si fa anche una decodifica libera (greedy CTC) e un allineamento Levenshtein con la sequenza attesa, per catturare per esempio `/ɹ/` finale pronunciata in modalità en-GB o la vocale epentetica italiana (*"I'm-a going"*).
6. **Score parola** = media dei fonemi pesata (i fonemi critici per italiani pesano di più). **Score frase** = media delle parole.
7. Soglie verde/giallo/rosso in configurazione, **calibrate in Fase 0**, mai hardcodate.
8. Ogni tentativo salva `scorer_version`: se cambiano modello o soglie, i punteggi storici non sono confrontabili e la dashboard deve saperlo.

**Limiti noti da comunicare in UI:** il punteggio è una stima automatica, non un giudizio di un insegnante; le differenze sottili tra accenti (es. qualità di certe vocali US vs GB) sono rilevate in modo poco affidabile.

### 3.6 Metriche di fluenza (economiche, dai timestamp di Whisper)
Velocità (parole/min e articulation rate esclusi i silenzi), numero e durata delle pause > 300 ms, filler (*uh, um, ehm, eh*), ripetizioni e false partenze. Coprono la promessa di "fluenza" della v1, che prima non aveva alcuna funzione associata. Word stress e intonazione (estrazione F0): candidati per Fase 4.

### 3.7 TTS
- **Kokoro-82M** (pacchetto `kokoro` o `mlx-audio`), voci americane (`af_*`, `am_*`) e britanniche (`bf_*`, `bm_*`). Voce di default per accento selezionabile.
- Rallentamento tramite il parametro nativo `speed` (0.7 / 0.85 / 1.0), non con time-stretch del file.
- Cache su disco con chiave `hash(testo, voce, velocità)`.
- **Test di regressione automatico:** l'audio Kokoro di una frase passato allo scorer deve ottenere punteggio alto. Se non succede, lo scorer è rotto.

### 3.8 Gestione modelli
- Download al primo avvio con barra di progresso e checksum, in `~/Library/Application Support/AccentForge/models/`.
- Pre-warming in background all'avvio; la UI è utilizzabile subito e mostra lo stato.
- Footprint stimato: ~3–4 GB di RAM con Whisper turbo + wav2vec2 large + Kokoro **[Ipotesi, da misurare]**. Profilo "leggero" per Mac con 8 GB: Whisper `small.en`/`distil`, modello acustico base.

---

## 4. Integrazione Claude

### 4.1 Modelli
Configurabili in Impostazioni, mai hardcodati nel codice:
- `coach_model` (analisi e coaching approfondito), default `claude-sonnet-5-5`
- `fast_model` (risposte in ruolo, micro-feedback), default `claude-haiku-5-5`

Prima di implementare, verificare model ID e parametri correnti su https://docs.claude.com.

### 4.2 Structured outputs
Usare i JSON outputs (`output_config.format` con `json_schema`); in Python `client.messages.parse()` con modelli Pydantic. Lo schema non supporta vincoli di lunghezza o numerici: limiti come "max 2 errori" vanno nel prompt e verificati con validazione post-hoc (troncare, non fallire).

Schemi principali (bozza):

```python
class PhonemeIssue(BaseModel):
    word: str
    expected_ipa: str
    detected_ipa: str | None
    tip_it: str              # istruzione articolatoria concreta, max ~25 parole

class DrillFeedback(BaseModel):
    summary_it: str          # 1 frase
    top_issues: list[PhonemeIssue]   # max 2, scelti tra quelli nei dati
    next_attempt_tip_it: str

class GrammarIssue(BaseModel):
    span: str                # porzione esatta della frase utente
    category: Literal["tense", "preposition", "article", "word_order",
                      "false_friend", "calque", "vocabulary", "other"]
    correction: str
    explanation_it: str

class ConversationTurnAnalysis(BaseModel):
    issues: list[GrammarIssue]
    natural_version: str     # come lo direbbe un madrelingua nell'accento scelto
    pronunciation_focus: list[PhonemeIssue]   # max 2, solo dai dati forniti

class DrillSentence(BaseModel):
    text: str                # max ~15 parole
    target_phonemes: list[str]
    level: Literal["A2", "B1", "B2", "C1"]

class GeneratedDrillSet(BaseModel):
    sentences: list[DrillSentence]
```

### 4.3 Conversazione: due chiamate parallele per turno
1. **Risposta in ruolo** (`fast_model`, streaming testo) → spezzata per frase → TTS frase per frase → audio inviato in streaming alla UI. Obiettivo: la prima frase parla mentre Claude scrive la seconda.
2. **Analisi del turno** (`coach_model`, structured output `ConversationTurnAnalysis`) → popola il drawer quando è pronta, senza bloccare la conversazione.

Accento: Claude adatta lessico e ortografia (*color/colour, apartment/flat, elevator/lift*); il suono dell'accento lo dà la voce TTS.

### 4.4 Prompt caching
System prompt + persona + scenario come prefisso stabile con `cache_control`. Storico conversazione oltre N turni (config, default 12) riassunto da `fast_model`.

### 4.5 Costi
Salvare `usage` di ogni chiamata (input, output, cache read/write). Mostrare costo stimato per sessione e per mese. Tabella prezzi in configurazione **[DA VERIFICARE prezzi correnti]**. Limite di spesa mensile opzionale con avviso all'80% e blocco delle chiamate al 100%.

### 4.6 Errori e offline
Retry con backoff esponenziale su 429/5xx/overloaded. Senza rete o senza chiave: il drill funziona con punteggi e color-coding locali, il coaching testuale è sostituito da un messaggio chiaro. La conversazione richiede Claude.

---

## 5. Funzionalità

### 5.1 Impostazioni
- Switch immediato en-US / en-GB.
- API key: salva in Keychain, testa connessione, cancella.
- Modelli Claude (`coach_model`, `fast_model`), lingua delle spiegazioni (italiano/inglese).
- Velocità audio modello (0.7x, 0.85x, 1.0x), voce TTS per accento.
- Microfono, conservazione registrazioni (giorni, default 30), limite di spesa.

### 5.2 Modalità Drill & Shadowing
1. **Frase:** curata (set iniziale di ~60 frasi incluso nel repo, 10 per fonema critico), generata da Claude per fonemi target, o incollata dall'utente (max 15 parole per tentativo; testi più lunghi vengono spezzati in frasi).
2. **Ascolto modello** alla velocità scelta.
3. **Registrazione:** push-to-talk (barra spaziatrice tenuta premuta) o start/stop con stop automatico dopo 1,5 s di silenzio.
4. **Feedback:**
   - Color-coding per parola (subito, dal motore locale).
   - Dettaglio fonemi al click: atteso vs rilevato, score.
   - A/B playback: modello vs registrazione, anche della singola parola (grazie ai timestamp dell'allineamento).
   - Coaching di Claude (`DrillFeedback`): massimo 2 problemi, come muovere lingua/labbra/respiro rispetto all'italiano, un consiglio per il prossimo tentativo. Niente muri di testo.
   - Tentativi ripetuti sulla stessa frase con confronto del punteggio rispetto al tentativo precedente.

**Fonemi e fenomeni critici per italiani** (catalogo iniziale): `/θ/` `/ð/`, `/ɪ/` vs `/iː/`, `/æ/` vs `/ʌ/` vs `/ɑː/`, schwa `/ə/` e riduzione vocalica, `/ɜː/` (*bird*), `/h/` iniziale (*ham* vs *am*), `/ɹ/` americana vs non-rhotic britannica, aspirazione di `/p t k/`, `/ŋ/` senza `/g/` finale (*sing*), consonanti finali e vocale epentetica, L velare (*dark L*).

### 5.3 Modalità Conversazione / Roleplay
1. **Scenari predefiniti:** Colloquio di lavoro, Riunione / Stand-up tech, Viaggio / Hotel / Aeroporto, Ristorante / Vita quotidiana, Chiacchiera informale. Ogni scenario è un file di configurazione (persona, obiettivo, livello, frase di apertura).
2. **Scenario libero:** l'utente descrive il contesto (es. *"Stiamo negoziando una timeline di progetto con un cliente a Londra"*).
3. **Flusso:** turni a push-to-talk (input testuale opzionale). Trascrizione locale → scoring fonetico → chiamate parallele §4.3. Claude resta nel ruolo.
4. **Drawer di correzione (non invasivo):**
   - *Quello che hai detto* con errori evidenziati (tempi verbali, preposizioni, false friends, calchi).
   - *Versione naturale* nell'accento scelto, con pulsante di ascolto.
   - Breve spiegazione.
   - 1–2 errori di pronuncia più impattanti con micro-consiglio e ascolto della parola corretta.
   - Metriche di fluenza del turno (pause, filler, velocità).
5. **Fine sessione:** riepilogo con i 3 punti su cui lavorare e pulsante "allena questi suoni" (crea un drill).

### 5.4 Memoria dei punti deboli e dashboard
- Fonemi più sbagliati nel tempo e trend (solo punteggi con la stessa `scorer_version`).
- Errori grammaticali/lessicali ricorrenti per categoria.
- Andamento della fluenza (pause, filler, velocità).
- Pulsante **"Genera sessione di recupero"**: Claude riceve le statistiche aggregate e restituisce un `GeneratedDrillSet` o uno scenario di roleplay mirato.

---

## 6. Modello dati (SQLite)

| Tabella | Campi principali |
|---|---|
| `settings` | `key`, `value_json` |
| `sessions` | `id`, `mode` (`drill`/`conversation`), `accent`, `scenario_id`, `custom_prompt`, `started_at`, `ended_at` |
| `attempts` | `id`, `session_id`, `created_at`, `target_text` (null in conversazione), `transcript`, `audio_path`, `overall_score`, `wpm`, `pause_count`, `pause_ms_total`, `filler_count`, `scorer_version` |
| `word_scores` | `id`, `attempt_id`, `idx`, `word`, `score`, `start_ms`, `end_ms` |
| `phoneme_scores` | `id`, `word_score_id`, `idx`, `expected`, `detected`, `score`, `error_type` (`substitution`/`deletion`/`insertion`/`none`) |
| `grammar_issues` | `id`, `attempt_id`, `category`, `span`, `correction`, `explanation` |
| `conversation_turns` | `id`, `session_id`, `idx`, `role`, `text`, `attempt_id` |
| `drill_sentences` | `id`, `text`, `accent` (null = entrambi), `target_phonemes_json`, `source` (`curated`/`claude`/`user`), `level` |
| `llm_calls` | `id`, `session_id`, `purpose`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `latency_ms`, `created_at` |

Registrazioni audio su disco in `~/Library/Application Support/AccentForge/recordings/`, eliminate secondo la retention configurata (i punteggi restano).

---

## 7. API interna (bozza)

| Metodo | Endpoint | Note |
|---|---|---|
| GET | `/health` | stato backend e modelli |
| GET/PUT | `/settings` | |
| PUT/DELETE | `/settings/api-key` · POST `/settings/api-key/test` | la chiave non viene mai restituita |
| GET | `/models/status` · POST `/models/download` | progresso via WS |
| POST | `/tts` | `{text, accent, speed, voice?}` → `audio/wav` (cache) |
| POST | `/drill/attempts` | multipart: wav + `target_text` + `accent` → punteggi parola/fonema + fluenza |
| GET | `/drill/attempts/{id}/feedback` | coaching Claude (separato, può arrivare dopo) |
| POST | `/drill/generate` | `{target_phonemes, count, level}` → `GeneratedDrillSet` |
| POST | `/conversations` | `{scenario_id | custom_prompt, accent}` |
| WS | `/conversations/{id}` | client invia audio del turno; server emette `transcript`, `reply_text_delta`, `reply_audio_chunk`, `analysis_ready`, `error` |
| GET | `/analytics/weaknesses` | aggregati per dashboard |
| POST | `/recovery-sessions` | genera drill/roleplay mirato |
| GET | `/usage` | costi per sessione/mese |

---

## 8. Requisiti non funzionali (misurabili)

**Latenza** (obiettivi su M3, **[Ipotesi]** da confermare in Fase 0):
- Drill: fine registrazione → color-coding parole ≤ 2 s (frase ≤ 15 parole). Coaching Claude visibile entro ulteriori 5 s.
- Conversazione: fine turno utente → primo audio della risposta ≤ 3 s; drawer correzioni ≤ 8 s.
- TTS: da cache < 100 ms; frase nuova < 1 s.
- Avvio app → UI utilizzabile ≤ 3 s; modelli pronti in background ≤ 20 s.

**Privacy:** l'audio non lascia mai il Mac. A Claude arriva solo testo. Nessuna telemetria.

**Sicurezza:** backend solo su `127.0.0.1` con token; chiave in Keychain; redazione di chiavi e token nei log.

**Qualità del codice:**
- Python: `ruff`, `pyright` (strict sui moduli core), `pytest`; test golden con fixture WAV.
- TS: `tsc --strict`, `eslint`, `vitest`.
- `make lint` e `make test` verdi a ogni fine fase.

---

## 9. Licenze (vincolo per la via commerciale)

| Componente | Licenza | Impatto |
|---|---|---|
| `espeak-ng` | GPL-3.0 | Distribuirlo in un'app closed-source è problematico |
| `phonemizer` | GPL-3.0 | Idem (è una libreria importata nel codice) |
| Kokoro-82M (pesi) | Apache-2.0 | OK; ma il G2P di Kokoro usa espeak-ng come fallback **[DA VERIFICARE]** |
| Whisper / `mlx-whisper` | MIT | OK |
| `wav2vec2-lv-60-espeak-cv-ft` | **[DA VERIFICARE]** | |
| Tauri | MIT / Apache-2.0 | OK |

Per l'uso personale non c'è problema. Per una distribuzione commerciale closed-source serve una verifica legale oppure la sostituzione del G2P con lessici a licenza permissiva (es. CMUdict per en-US, un lessico britannico permissivo, G2P neurale per le parole fuori lessico) e una verifica del fallback di Kokoro. Per questo l'interfaccia G2P (§3.3) è obbligatoria da subito. Questa sezione non è una consulenza legale.

---

## 10. Roadmap a fasi

Regola: non si passa alla fase successiva finché la Definition of Done (DoD) non è verificata.

### Fase 0: Spike fonetico (go/no-go) e scaffolding minimo
- Creare `CLAUDE.md`, `Makefile`, struttura repo.
- Script CLI `scripts/score.py --text "..." --wav file.wav --accent en-US` → JSON con punteggi per parola e fonema (§3.5), usando G2P + modello acustico.
- Dataset di prova in `tests/fixtures/audio/`: 10 frasi × (audio Kokoro + 2 registrazioni corrette dell'utente + 2 con errori voluti su `/θ/`, `/ɪ/–/iː/`, `/æ/`, `/h/`, schwa).
- Misurare latenza e RAM.
- **DoD / criterio go:** audio Kokoro con punteggio medio ≥ soglia verde; errori voluti segnalati (parola gialla o rossa) in ≥ 70% dei casi; falsi allarmi su registrazioni corrette ≤ 20% **[Ipotesi: soglie da rivedere dopo i primi risultati]**.
- **Se no-go:** si prova un modello acustico alternativo (§3.4); in subordine l'MVP usa solo scoring per parola (diff con Whisper + confidenza) e lo dichiara in UI.

### Fase 1: Scheletro app + Drill end-to-end
- Tauri + React, avvio/arresto backend, health, token.
- Download e pre-warming modelli con progresso.
- Impostazioni: accento, API key in Keychain con test, modelli, velocità.
- TTS Kokoro con cache; registrazione in UI; `/drill/attempts` con color-coding per parola.
- Coaching Claude con `DrillFeedback`; contabilità `llm_calls`.
- Set di frasi curate + frase incollata dall'utente.
- Persistenza base (`sessions`, `attempts`, `word_scores`).
- **DoD:** un drill completo (ascolto → registrazione → colori → coaching) funziona su en-US ed en-GB; senza rete il drill mostra comunque i colori; latenza entro §8; test verdi.

### Fase 2: Conversazione / Roleplay
- 5 scenari predefiniti + scenario libero.
- WebSocket turni, chiamate parallele §4.3, TTS in streaming per frase.
- Drawer correzioni (`ConversationTurnAnalysis`), prompt caching, riepilogo di fine sessione.
- **DoD:** conversazione di 10 turni senza blocchi della UI; primo audio della risposta entro §8; costo della sessione visibile.

### Fase 3: Fonetica avanzata, fluenza, memoria
- Dettaglio fonemi atteso/rilevato, inserzioni/omissioni (§3.5 punto 5).
- A/B playback anche per singola parola.
- Metriche di fluenza (§3.6) in drill e conversazione.
- Persistenza completa (`phoneme_scores`, `grammar_issues`), dashboard punti deboli, generazione sessioni di recupero.
- **DoD:** dopo 20 tentativi la dashboard mostra i fonemi peggiori e la sessione di recupero li allena davvero (le frasi generate contengono quei fonemi, verificato via G2P).

### Fase 4: Rifinitura e predisposizione commerciale
- Ottimizzazione latenza, VAD automatico (es. Silero) per la conversazione.
- Importazione di testi/articoli per lettura ad alta voce, spezzati in frasi.
- Word stress e intonazione (sperimentale).
- Packaging standalone (Python incluso nell'app, firma e notarizzazione macOS).
- Risoluzione delle licenze (§9) e astrazione per licenze/account opzionali senza impattare la UX locale.

---

## 11. Note operative per Claude Code
- Lavorare una fase alla volta; a fine fase eseguire `make lint test` e verificare la DoD prima di proseguire.
- Verificare la documentazione corrente di `anthropic` SDK, `mlx-whisper`, `kokoro`/`mlx-audio`, `torchaudio.functional.forced_align` prima di usarli: le API cambiano.
- Nessun valore magico nel codice: soglie, model ID, prezzi e limiti stanno in configurazione.
- Le fixture audio e i test golden dello scorer sono la rete di sicurezza: ogni modifica a G2P, mapping o soglie deve passarli e incrementare `scorer_version`.
- Mai loggare o committare la API key.

---

## 12. Domande aperte
1. Quanta RAM ha il Mac M3? (determina il profilo modelli)
2. Spiegazioni di default in italiano o in inglese?
3. Per quanti giorni conservare le registrazioni?
4. La via commerciale è concreta (quindi risolvere §9 presto) o solo un'opzione lontana?

---

## Appendice: cosa cambia rispetto alla v1
- Fissate le scelte lasciate aperte (Tauri, DB solo nel backend, registrazione nella UI, chi chiama Claude).
- Esplicitato che Claude non riceve audio: il feedback di pronuncia nell'MVP della v1 non era realizzabile senza motore fonetico.
- Aggiunta Fase 0 di validazione dello scoring (rischio tecnico principale) e riordinata la roadmap: drill con colori in Fase 1, conversazione in Fase 2.
- Specificato l'algoritmo di scoring (forced alignment + GOP + rilevamento inserzioni) e il problema di Whisper che "corregge" gli errori.
- Aggiunte metriche di fluenza, prima promesse ma senza funzione.
- Aggiornati i model ID di Claude e resi configurabili; schemi structured output; chiamate parallele in conversazione; contabilità costi.
- Aggiunti modello dati, API interna, obiettivi di latenza misurabili, sicurezza del backend locale, gestione download modelli, sezione licenze, non-obiettivi, DoD per fase.
