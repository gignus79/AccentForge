# Fase 0: decisione go/no-go

**Decisione: GO** (12 dicembre 2026, presa dall'utente). Si passa alla Fase 1.

## Dati (scorer `0.2.0+n1`, parametri invariati, registrazioni utente en-US)

| Criterio PRD §10 | Risultato | Esito |
|---|---|---|
| Audio Kokoro: media ≥ soglia verde | media 81,5 | PASS |
| Errori voluti dell'utente segnalati ≥ 70% | 84% di 94 parole | PASS |
| Falsi allarmi su registrazioni "corrette" dell'utente ≤ 20% | 40% di 152 parole | FAIL |
| Falsi allarmi su parlato corretto (Kokoro, en-US) | 10% di 152 parole | PASS |

Il report completo, rigenerato a ogni `make spike`, è in [phase0_report.md](phase0_report.md).

## Perché go nonostante il 40%

- Le registrazioni "corrette" dell'utente contengono errori reali da italiano: h omessa (has, his, Harry,
  huge), /ɪ/→/iː/ (fill, his), /æ/→/ɛ/ (sat, habit, have), "thinking" con -n finale, "own" letto come "on".
  Su 61 parole segnalate, circa 25 sono di questo tipo: lo scorer le segnala correttamente, ma la metrica
  le conta come falsi allarmi. Senza un ascoltatore madrelingua non si possono separare.
- Su parlato davvero corretto (Kokoro) i falsi allarmi sono il 10% in en-US.
- Il microfono non è la causa: il rapporto segnale/rumore mediano delle registrazioni è di circa 48 dB.

## Cosa non è stato cambiato, e perché

- **Soglie calibrate** (`make calibrate`: llr_scale 1.0, min_blend 0.3, verde 55): una validazione
  incrociata a 2 fold sulle frasi è instabile. I parametri cambiano da un fold all'altro; sulle frasi
  escluse il rilevamento va dal 57 all'85% e i falsi allarmi dal 20 al 23%, e in un fold nessuna
  configurazione rispetta il 20%. Con 40 clip la taratura non è affidabile: `scoring.toml` resta invariato.
- **Varianti di pronuncia per le parole funzione:** le frasi s09 e s10 hanno come errore voluto proprio
  le forme piene di "to" e "the". Accettarle come varianti nasconderebbe gli errori da insegnare. Le sole
  varianti innocue ("want" /wʌnt/, "and" /ən/, "at" /ət/) riguardano 3-5 parole su 152.

## Limiti noti da portare in Fase 1

- Errori vocalici sottili (/æ/→/ɛ/, /ɪ/→/iː/, schwa) a volte non segnalati: il modello acustico ha un
  prior lessicale (vedi CLAUDE.md).
- Alcune parole risultano gialle (punteggio 59-70) senza un fonema chiaramente sbagliato.
- Le parole funzione nel parlato veloce ("to", "at", "the" in "on the hill") a volte risultano cancellate.
- en-GB non è stato verificato su registrazioni dell'utente.
- Da raccogliere in Fase 1: segnalazioni dell'utente sui falsi allarmi, per ricalibrare con più dati.
