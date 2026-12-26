<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="marketing/brand/logo-lockup-on-dark.svg">
    <img src="marketing/brand/logo-lockup.svg" alt="AccentForge" width="340">
  </picture>
</h1>

<div align="center">

**La pronuncia inglese, suono per suono**

App per Mac che allena la pronuncia e la scioltezza in inglese di chi parla italiano.<br>
Leggi una frase ad alta voce: l'app valuta ogni suono **sul tuo computer**, ti dice quali
sistemare per primi e come, e ti fa riprovare subito.

![macOS su Apple Silicon](https://img.shields.io/badge/macOS-Apple%20Silicon-0b853d?logo=apple&logoColor=white)
![Tauri 2](https://img.shields.io/badge/Tauri-2-046d65?logo=tauri&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-046d65?logo=react&logoColor=white)
![Python 3.12](https://img.shields.io/badge/Python-3.12-046d65?logo=python&logoColor=white)
![Interfaccia in italiano](https://img.shields.io/badge/interfaccia-italiano-00785b)
![Tutti i diritti riservati](https://img.shields.io/badge/licenza-tutti%20i%20diritti%20riservati-39564b)

[Pagina del progetto](https://giorgiolovecchio.com/progetti-ai/accentforge) ·
[Presentazione in PDF](marketing/pitch/AccentForge-pitch-it.pdf) ·
[Qualità e test](docs/quality_report.md) ·
[English](#in-english)

![La schermata di allenamento dopo un tentativo: punteggio, parole colorate e consigli](marketing/static/hero-it.png)

</div>

## Indice

- [Che cosa fa](#che-cosa-fa)
- [Come funziona](#come-funziona)
- [La tua voce resta sul Mac](#la-tua-voce-resta-sul-mac)
- [Compilarla e aprirla](#compilarla-e-aprirla)
- [Per chi sviluppa](#per-chi-sviluppa)
- [Test e qualità](#test-e-qualità)
- [Stato del progetto](#stato-del-progetto)
- [Limiti noti](#limiti-noti)
- [Documenti](#documenti)
- [Licenza](#licenza)

## Che cosa fa

<table>
  <tr>
    <td width="25%"><img src="marketing/static/feature-scoring-it.png" alt="Il punteggio di una frase, parola per parola e suono per suono"></td>
    <td width="25%"><img src="marketing/static/feature-conversation-it.png" alt="Una conversazione guidata con le correzioni di un turno"></td>
    <td width="25%"><img src="marketing/static/feature-progress-it.png" alt="Il grafico dei progressi e i suoni più deboli"></td>
    <td width="25%"><img src="marketing/static/feature-privacy-it.png" alt="Che cosa resta sul Mac e che cosa va a Claude"></td>
  </tr>
</table>

| | In breve | Nel dettaglio |
| --- | --- | --- |
| 🏠 | **Home** | La schermata da cui si parte, e a cui riporta il logo: i giorni di fila, la media del periodo, l'andamento, i tre suoni da rifinire con un tasto per allenarli subito, gli ultimi tentativi e un controllo di che cosa è pronto (chiave di Claude, microfono, modelli). |
| 🎯 | **Allenamento** | Ascolti una voce modello, registri la tua, ricevi un punteggio per ogni parola e per ogni suono. Gli errori che contano di più vengono prima ("atteso /θ/, rilevato /t/"), ciascuno con un consiglio su come muovere la bocca scritto per chi parla italiano, le coppie minime per esercitarsi e la ripetizione della singola parola. Le frasi arrivano da una raccolta divisa per suono, da un tuo testo o da Claude. |
| 💬 | **Conversazione** | Parli con un interlocutore che ti risponde a voce: colloquio di lavoro, riunione, viaggio, ristorante, due chiacchiere, oppure uno scenario che descrivi tu. Ogni tuo turno riceve un punteggio di pronuncia e una revisione di grammatica e naturalezza. Alla fine trovi un riepilogo e una serie di frasi costruita sui tuoi suoni deboli. |
| 📈 | **Progressi** | L'andamento di punteggio e scioltezza, i suoni più deboli con quello che di solito dici al loro posto, lo storico completo con le tue registrazioni e le sessioni di recupero mirate su quei suoni. |
| 🎙️ | **Microfono** | Premi una volta e parli: la registrazione si ferma da sola quando smetti. La voce viene riconosciuta rispetto al rumore della stanza e portata a un livello normale prima del punteggio, quindi funziona anche con il volume d'ingresso del Mac basso. Nelle Impostazioni scegli l'ingresso (microfono interno, USB, scheda audio) e lo provi, con livello e riascolto. |
| 📖 | **Guida ai suoni** | Una scheda, consultabile senza rete, per ogni suono inglese difficile per un italiano: come si articola, con che cosa lo si confonde, le parole per provarlo. |

<div align="center">
  <img src="marketing/animated/loop-1080.gif" alt="Animazione: una frase viene valutata e un suono viene corretto" width="420">
</div>

## Come funziona

Due processi sul tuo Mac: la finestra dell'app e un motore locale che fa tutto il lavoro sull'audio.
Claude entra in gioco solo per spiegare e conversare, e riceve solo testo.

```mermaid
flowchart LR
  subgraph mac["Il tuo Mac"]
    direction LR
    ui["Finestra dell'app<br/>Tauri 2 + React"]
    eng["Motore locale<br/>Python, FastAPI su 127.0.0.1"]
    g2p["Pronuncia attesa<br/>espeak-ng"]
    am["Punteggio per suono<br/>wav2vec2 + GOP"]
    tts["Voce modello<br/>Kokoro"]
    asr["Trascrizione e ritmo<br/>Whisper su MLX"]
    db[("Storico e registrazioni<br/>SQLite e file audio")]
    ui <-- "porta casuale, token di sessione" --> eng
    eng --> g2p
    eng --> am
    eng --> tts
    eng --> asr
    eng --> db
  end
  claude["Claude, API Anthropic<br/>con la tua chiave"]
  eng -. "solo testo: la frase e gli errori trovati" .-> claude
```

| Compito | Chi lo svolge | Dove |
| --- | --- | --- |
| Punteggio della pronuncia | Modello fonetico wav2vec2 e *goodness of pronunciation* sulle verosimiglianze CTC | Sul tuo Mac |
| Pronuncia attesa di ogni parola | espeak-ng, attraverso phonemizer | Sul tuo Mac |
| Voce modello | Kokoro | Sul tuo Mac |
| Trascrizione, ritmo e pause | Whisper su MLX | Sul tuo Mac |
| Spiegazioni, interlocutore, frasi su misura | Claude, con la tua chiave API | API Anthropic |

La cartella [services/engine/config/](services/engine/config/) contiene tutto ciò che si può regolare:
soglie, pesi, varianti accettate per accento, frasi, scenari, consigli. Nel codice non ci sono numeri
magici.

## La tua voce resta sul Mac

> [!IMPORTANT]
> Claude non riceve mai audio. Riceve il testo della frase e l'elenco degli errori che lo scorer
> locale ha trovato, e può spiegare solo quelli: tutto il resto viene scartato prima di arrivare a
> schermo. I giudizi sulla pronuncia vengono soltanto dal motore locale.

- Le registrazioni restano in una cartella del tuo utente e le elimini dalle Impostazioni.
- La chiave API è custodita nel Portachiavi di macOS, mai in un file.
- Nelle Impostazioni fissi un tetto di spesa mensile: raggiunto quello, il motore smette di chiamare Claude.
- Senza chiave, o senza rete, l'allenamento funziona lo stesso: punteggio, parole colorate e consigli
  della guida. Mancano le spiegazioni di Claude, la conversazione e le frasi generate.
- Non ci sono account, registrazione o accesso: l'app è tua e gira sul tuo computer.

## Compilarla e aprirla

> [!NOTE]
> Queste istruzioni servono a chi valuta il progetto o ha il permesso dell'autore: vedi
> [Licenza](#licenza). Non esiste ancora un pacchetto pronto da scaricare.

| Serve | Perché |
| --- | --- |
| Un Mac con Apple Silicon | I modelli girano su Metal e MLX |
| [Homebrew](https://brew.sh), [uv](https://docs.astral.sh/uv/), `espeak-ng` | Il motore Python e la pronuncia attesa |
| Node con pnpm, una toolchain Rust | Solo per compilare l'app |
| Qualche GB di spazio e la rete, la prima volta | Modelli da Hugging Face e ambiente del motore (circa 1,4 GB) |

```bash
brew install uv espeak-ng   # una volta sola
make setup                  # dipendenze Python e JavaScript
make install                # compila AccentForge.app e la copia in /Applications
```

Al primo avvio l'app installa da sé l'ambiente del motore in
`~/Library/Application Support/app.accentforge.desktop` (qualche minuto, serve la rete), poi scarica i
modelli mostrando l'avanzamento. Dagli avvii successivi resta solo il caricamento dei modelli.

Per usare Claude apri **Impostazioni**, incolla la tua chiave API Anthropic, salvala e premi *Verifica*.
Finché la chiave manca l'app lo ricorda con un avviso in alto: punteggi e colori funzionano lo stesso.
Sempre nelle **Impostazioni**, alla voce *Microfono*, scegli l'ingresso audio e provalo.

L'app non è firmata né autenticata da Apple, e il pacchetto contiene i sorgenti del motore, non
Python: per questo `uv` e `espeak-ng` devono essere installati sul Mac.

## Per chi sviluppa

```text
apps/desktop          Finestra Tauri 2 (Rust) e interfaccia React: avvia e ferma il motore
services/engine       Motore Python: FastAPI su 127.0.0.1, porta casuale, token di sessione
  engine/phonetics    G2P, normalizzazione, modello acustico, punteggio
  engine/llm          Le chiamate a Claude e il filtro su ciò che può dire
  config              Soglie, frasi, scenari, consigli (TOML)
packages/contracts    Tipi TypeScript generati dallo schema OpenAPI del motore
marketing             Logo, immagini, video e presentazione, generati da uno script
docs                  Rapporti della fase 0 e rapporto sulla qualità
```

<details>
<summary><b>Tutti i comandi</b></summary>

| Comando | Che cosa fa |
| --- | --- |
| `make setup` | Installa espeak-ng, le dipendenze Python (`uv sync`) e JavaScript (`pnpm install`) |
| `make dev` | Avvia l'app con ricarica a caldo; la finestra avvia il motore |
| `make engine` | Avvia solo il motore, che stampa porta e token su stdout |
| `make lint` | ruff, pyright, tsc, eslint, clippy |
| `make test` | pytest, vitest, cargo test |
| `make test-fast` | pytest senza i test che caricano il modello acustico |
| `make e2e` | Ogni schermata in Chromium e WebKit, su un motore simulato |
| `make e2e-real` | L'interfaccia vera sul motore vero, con una voce sintetica come microfono |
| `make contracts` | Rigenera i tipi TypeScript dopo aver cambiato l'API |
| `make screenshots` | Rifà le schermate di riferimento in `marketing/screenshots` |
| `node marketing/build.mjs` | Ricostruisce tutto il materiale di marketing |
| `make build` | Compila `AccentForge.app`, non firmata |
| `make install` | Compila e copia in `/Applications` |
| `make score TEXT="..." WAV=file.wav ACCENT=en-GB` | Valuta una registrazione da riga di comando |

</details>

Le regole del progetto, l'architettura dello scorer e i limiti noti del modello sono in
[CLAUDE.md](CLAUDE.md). Chi cambia G2P, normalizzazione, parametri di punteggio o modello acustico
deve aumentare `scorer_version` e lasciare verdi i test sulle registrazioni di riferimento.

## Test e qualità

| Livello | Che cosa esercita | Test |
| --- | --- | ---: |
| Motore | G2P, scorer, registrazioni di riferimento, API, conversazione, chiamate a Claude con trasporto finto | 168 |
| Logica dell'interfaccia | Funzioni pure: testi, grafici, percorsi, tema, stato della conversazione, riconoscimento della voce e livello audio | 106 |
| Interfaccia nel browser | Ogni schermata e ogni stato in Chromium e WebKit, su un motore simulato | 510 |
| Catena reale | Interfaccia, motore e modelli veri, una voce sintetica al posto del microfono, anche 40 dB più bassa | 7 |
| Finestra Rust | Scelta del motore, comando `uv`, primo avvio, messaggi di errore | 13 |

Accessibilità, controllata in automatico su 24 stati dell'interfaccia: regole axe in tema chiaro e
scuro (i criteri WCAG 2.2 A e AA che una macchina può verificare), bersagli di almeno 24 px, nessuno
scorrimento orizzontale a 320, 390, 820 e 1280 px. In più: un giro completo di correzione da sola
tastiera, focus sempre visibile, zoom al 200% sul risultato dell'allenamento, movimento ridotto. Lo
stato di una parola non è mai affidato al solo colore: ha sempre icona ed etichetta.

Che cosa coprono questi test, i risultati e che cosa **non** dicono:
[docs/quality_report.md](docs/quality_report.md).

## Stato del progetto

| Fase | Contenuto | Stato |
| --- | --- | --- |
| 0 | Prova di fattibilità del punteggio fonetico | ✅ Superata: [decisione](docs/phase0_decision.md), [rapporto](docs/phase0_report.md) |
| 1 | Scheletro dell'app e allenamento dalla frase al punteggio | ✅ Fatta |
| 2 | Conversazione e giochi di ruolo a voce | ✅ Fatta |
| 3 | Fonetica avanzata, scioltezza, memoria: dettaglio per suono, storico, suoni deboli, sessioni di recupero, guida | ✅ Fatta |
| 4 | Rifinitura: import di testi, stop automatico sul silenzio, app impacchettata | 🟡 In parte: mancano accento di parola e intonazione, Python dentro il pacchetto, firma e autenticazione Apple |

> [!WARNING]
> Le funzioni che usano Claude sono state provate finora solo con risposte simulate: durante lo
> sviluppo non era disponibile una chiave API. Il resto è stato provato sul motore e sui modelli veri.

## Limiti noti

- **Vocali sottili.** Il modello acustico è stato addestrato su pronunce da dizionario: nelle parole
  comuni a volte "corregge" da solo errori lievi sulle vocali e non li segnala. Gli errori sulle
  consonanti (TH, H) sono rilevati in modo affidabile.
- **Soglie non tarate.** Nella prova della fase 0 l'app ha segnalato l'84% delle parole sbagliate di
  proposito (94 parole), ma anche il 40% di quelle che l'autore riteneva corrette (152 parole); sulla
  voce sintetica americana i falsi allarmi sono il 10%. Quaranta registrazioni di una sola persona
  sono troppo poche per tarare le soglie.
- **Inglese britannico.** È gestito con varianti accettate; il modello tende all'americano e la R
  finale non viene controllata.
- **Accento di parola e intonazione** non sono valutati.
- **Solo macOS su Apple Silicon**, interfaccia solo in italiano.

## Documenti

| Documento | Contenuto |
| --- | --- |
| [20261127_AccentForge_PRD.md](20261127_AccentForge_PRD.md) | La specifica del prodotto |
| [docs/phase0_decision.md](docs/phase0_decision.md) | Perché la prova di fattibilità è stata considerata superata, e con quali riserve |
| [docs/phase0_report.md](docs/phase0_report.md) | I numeri della prova, registrazione per registrazione |
| [docs/quality_report.md](docs/quality_report.md) | Test d'uso, usabilità, accessibilità |
| [marketing/README.md](marketing/README.md) | Il materiale di marketing e come rigenerarlo (in inglese) |
| [marketing/brand/brand.md](marketing/brand/brand.md) | Logo, colori, tipografia, tono di voce (in inglese) |
| [SECURITY.md](SECURITY.md) | Come segnalare un problema di sicurezza |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Componenti di terzi e loro licenze |

## Licenza

Copyright © Giorgio Lovecchio. **Tutti i diritti riservati**: vedi [LICENSE](LICENSE). Il codice è
pubblico perché lo si possa leggere e valutare; non è open source, e per ogni altro uso serve il
permesso scritto dell'autore. Lo stesso vale per il nome, il logo e il contenuto di `marketing/`.

I componenti di terzi mantengono le proprie licenze, elencate in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Il calcolo della pronuncia attesa dipende da
phonemizer ed espeak-ng, che sono software GPL: vengono installati sul computer di chi usa l'app e non
fanno parte di questa repository.

## In English

AccentForge is a macOS app (Apple Silicon) that helps Italian speakers train English pronunciation
and fluency, in American or British English. You read a sentence aloud; the app scores every sound
on your Mac, shows which ones to fix first and how, and lets you try again straight away. It also
offers spoken role-play conversations, progress tracking and an offline guide to the sounds Italian
speakers find hard.

Scoring, the model voice and transcription run locally (wav2vec2, espeak-ng, Kokoro, Whisper on
MLX). Claude, with your own API key, only explains the issues the local scorer found and plays the
conversation partner: it receives text, never audio. The interface is in Italian.

The code is public to be read and evaluated; all rights are reserved. Project page (Italian):
<https://giorgiolovecchio.com/progetti-ai/accentforge>.
