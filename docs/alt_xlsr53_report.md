# AccentForge, Fase 0: report spike fonetico

Generato automaticamente da `scripts/evaluate_spike.py` il 2026-11-27 20:47.
Scorer `0.2.0+n1`, modello acustico `facebook/wav2vec2-xlsr-53-espeak-cv-ft`.
Parametri: llr_offset=0.0, llr_scale=2.0, min_blend=0.5, soglie verde=70.0 / giallo=45.0.

## Criteri go/no-go (PRD §10)

| Criterio | Risultato | Esito |
|---|---|---|
| Audio Kokoro: media ≥ soglia verde (70.0) | 25% of 304 words · mean score 75.3 · 40 clips | PASS |
| Errori voluti (registrazioni utente) segnalati ≥ 70% | n/a (no clips) | n/a |
| Falsi allarmi su registrazioni utente corrette ≤ 20% | n/a (no clips) | n/a |
| *Proxy:* errori sintetici Kokoro segnalati ≥ 70% | 62% of 188 words · mean score 63.7 · 40 clips | FAIL |
| *Proxy:* falsi allarmi su Kokoro ≤ 20% | 25% of 304 words · mean score 75.3 · 40 clips | FAIL |

## Per accento

- `kokoro_false_alarm[en-US]`: 24% of 152 words · mean score 76.6 · 20 clips
- `synerr_detection[en-US]`: 53% of 94 words · mean score 66.6 · 20 clips
- `user_false_alarm[en-US]`: n/a (no clips)
- `user_detection[en-US]`: n/a (no clips)
- `kokoro_false_alarm[en-GB]`: 27% of 152 words · mean score 73.9 · 20 clips
- `synerr_detection[en-GB]`: 70% of 94 words · mean score 60.8 · 20 clips
- `user_false_alarm[en-GB]`: n/a (no clips)
- `user_detection[en-GB]`: n/a (no clips)

## Latenza e memoria

- Caricamento scorer (modello + warmup): 12.2 s
- Scoring per frase (a caldo): mediana 76 ms, p95 118 ms
- Whisper: non misurato (usa --asr)
- RSS di picco del processo: 1411 MB

## Dettaglio parole

| clip | accent | words (score; **bold** = intended error, ⚠ = flagged) |
|---|---|---|
| s01_kokoro_af_heart | en-US | I 91 · think 78 · three 87 · things 77 · are 32 ⚠ · worth 70 · thinking 77 · about 73 |
| s01_kokoro_am_michael | en-US | I 91 · think 80 · three 85 · things 85 · are 39 ⚠ · worth 68 ⚠ · thinking 77 · about 67 ⚠ |
| s01_synerr_af_heart | en-US | I 90 · **think 56 ⚠** · **three 28 ⚠** · **things 37 ⚠** · are 38 ⚠ · **worth 25 ⚠** · **thinking 35 ⚠** · about 70 |
| s01_synerr_am_michael | en-US | I 89 · **think 71** · **three 31 ⚠** · **things 33 ⚠** · are 31 ⚠ · **worth 27 ⚠** · **thinking 38 ⚠** · about 66 ⚠ |
| s02_kokoro_af_heart | en-US | My 90 · brother 68 ⚠ · and 36 ⚠ · father 77 · were 56 ⚠ · there 39 ⚠ · with 85 · them 83 |
| s02_kokoro_am_michael | en-US | My 91 · brother 73 · and 65 ⚠ · father 75 · were 63 ⚠ · there 38 ⚠ · with 81 · them 75 |
| s02_synerr_af_heart | en-US | My 91 · **brother 68 ⚠** · and 56 ⚠ · **father 72** · were 61 ⚠ · **there 9 ⚠** · **with 19 ⚠** · **them 42 ⚠** |
| s02_synerr_am_michael | en-US | My 95 · **brother 75** · and 71 · **father 63 ⚠** · were 63 ⚠ · **there 12 ⚠** · **with 78** · **them 75** |
| s03_kokoro_af_heart | en-US | Please 88 · sit 76 · in 78 · this 31 ⚠ · seat 87 · and 67 ⚠ · fill 83 · the 95 · sheet 87 |
| s03_kokoro_am_michael | en-US | Please 87 · sit 66 ⚠ · in 79 · this 86 · seat 89 · and 73 · fill 91 · the 93 · sheet 86 |
| s03_synerr_af_heart | en-US | Please 89 · **sit 44 ⚠** · **in 76** · **this 86** · seat 86 · and 77 · **fill 66 ⚠** · the 94 · sheet 86 |
| s03_synerr_am_michael | en-US | Please 88 · **sit 38 ⚠** · **in 86** · **this 80** · seat 81 · and 73 · **fill 35 ⚠** · the 93 · sheet 56 ⚠ |
| s04_kokoro_af_heart | en-US | The 93 · ship 91 · will 68 ⚠ · leave 90 · in 93 · fifteen 90 · minutes 63 ⚠ |
| s04_kokoro_am_michael | en-US | The 94 · ship 92 · will 86 · leave 93 · in 92 · fifteen 91 · minutes 64 ⚠ |
| s04_synerr_af_heart | en-US | The 93 · **ship 31 ⚠** · **will 89** · leave 87 · **in 91** · fifteen 90 · **minutes 40 ⚠** |
| s04_synerr_am_michael | en-US | The 93 · **ship 31 ⚠** · **will 88** · leave 89 · **in 92** · fifteen 89 · **minutes 64 ⚠** |
| s05_kokoro_af_heart | en-US | The 93 · black 78 · cat 74 · sat 64 ⚠ · on 81 · a 88 · bag 77 |
| s05_kokoro_am_michael | en-US | The 92 · black 79 · cat 75 · sat 68 ⚠ · on 80 · a 89 · bag 80 |
| s05_synerr_af_heart | en-US | The 93 · **black 76** · **cat 56 ⚠** · **sat 55 ⚠** · on 77 · a 89 · **bag 65 ⚠** |
| s05_synerr_am_michael | en-US | The 93 · **black 79** · **cat 73** · **sat 38 ⚠** · on 79 · a 89 · **bag 59 ⚠** |
| s06_kokoro_af_heart | en-US | That 78 · man 73 · has 54 ⚠ · a 87 · bad 75 · habit 78 |
| s06_kokoro_am_michael | en-US | That 80 · man 65 ⚠ · has 52 ⚠ · a 88 · bad 79 · habit 74 |
| s06_synerr_af_heart | en-US | **That 74** · **man 75** · **has 54 ⚠** · a 87 · **bad 75** · **habit 73** |
| s06_synerr_am_michael | en-US | **That 72** · **man 58 ⚠** · **has 52 ⚠** · a 87 · **bad 60 ⚠** · **habit 75** |
| s07_kokoro_af_heart | en-US | Harry 47 ⚠ · has 54 ⚠ · a 90 · huge 75 · house 72 · on 70 · the 87 · hill 89 |
| s07_kokoro_am_michael | en-US | Harry 53 ⚠ · has 51 ⚠ · a 91 · huge 64 ⚠ · house 72 · on 71 · the 84 · hill 86 |
| s07_synerr_af_heart | en-US | **Harry 37 ⚠** · **has 23 ⚠** · a 85 · **huge 26 ⚠** · **house 38 ⚠** · on 60 ⚠ · the 88 · **hill 37 ⚠** |
| s07_synerr_am_michael | en-US | **Harry 35 ⚠** · **has 17 ⚠** · a 66 ⚠ · **huge 25 ⚠** · **house 30 ⚠** · on 66 ⚠ · the 87 · **hill 38 ⚠** |
| s08_kokoro_af_heart | en-US | He 85 · hopes 73 · to 89 · have 76 · his 52 ⚠ · own 75 · home 76 |
| s08_kokoro_am_michael | en-US | He 87 · hopes 76 · to 92 · have 81 · his 63 ⚠ · own 73 · home 77 |
| s08_synerr_af_heart | en-US | **He 82** · **hopes 77** · to 55 ⚠ · **have 73** · **his 58 ⚠** · own 74 · **home 73** |
| s08_synerr_am_michael | en-US | **He 79** · **hopes 71** · to 70 · **have 56 ⚠** · **his 41 ⚠** · own 75 · **home 77** |
| s09_kokoro_af_heart | en-US | I 93 · want 56 ⚠ · to 83 · go 72 · to 79 · the 87 · station 89 · at 75 · seven 86 |
| s09_kokoro_am_michael | en-US | I 92 · want 54 ⚠ · to 61 ⚠ · go 74 · to 82 · the 92 · station 88 · at 77 · seven 84 |
| s09_synerr_af_heart | en-US | I 92 · want 57 ⚠ · **to 81** · go 73 · **to 86** · **the 88** · **station 74** · at 70 · **seven 85** |
| s09_synerr_am_michael | en-US | I 94 · want 56 ⚠ · **to 71** · go 75 · **to 78** · **the 88** · **station 74** · at 71 · **seven 84** |
| s10_kokoro_af_heart | en-US | The 89 · doctor 78 · told 74 · us 58 ⚠ · about 65 ⚠ · the 87 · problem 77 |
| s10_kokoro_am_michael | en-US | The 91 · doctor 78 · told 78 · us 65 ⚠ · about 65 ⚠ · the 90 · problem 76 |
| s10_synerr_af_heart | en-US | **The 90** · **doctor 50 ⚠** · told 74 · us 63 ⚠ · **about 67 ⚠** · **the 79** · **problem 76** |
| s10_synerr_am_michael | en-US | **The 89** · **doctor 62 ⚠** · told 75 · us 65 ⚠ · **about 67 ⚠** · **the 68 ⚠** · **problem 76** |
| s01_kokoro_bf_emma | en-GB | I 91 · think 75 · three 87 · things 80 · are 48 ⚠ · worth 68 ⚠ · thinking 74 · about 70 |
| s01_kokoro_bm_george | en-GB | I 90 · think 78 · three 75 · things 80 · are 67 ⚠ · worth 67 ⚠ · thinking 77 · about 71 |
| s01_synerr_bf_emma | en-GB | I 89 · **think 47 ⚠** · **three 30 ⚠** · **things 34 ⚠** · are 55 ⚠ · **worth 25 ⚠** · **thinking 35 ⚠** · about 66 ⚠ |
| s01_synerr_bm_george | en-GB | I 92 · **think 40 ⚠** · **three 30 ⚠** · **things 36 ⚠** · are 59 ⚠ · **worth 24 ⚠** · **thinking 37 ⚠** · about 75 |
| s02_kokoro_bf_emma | en-GB | My 90 · brother 71 · and 32 ⚠ · father 74 · were 53 ⚠ · there 35 ⚠ · with 85 · them 50 ⚠ |
| s02_kokoro_bm_george | en-GB | My 92 · brother 76 · and 36 ⚠ · father 73 · were 35 ⚠ · there 25 ⚠ · with 70 · them 77 |
| s02_synerr_bf_emma | en-GB | My 91 · **brother 59 ⚠** · and 34 ⚠ · **father 50 ⚠** · were 45 ⚠ · **there 5 ⚠** · **with 29 ⚠** · **them 24 ⚠** |
| s02_synerr_bm_george | en-GB | My 92 · **brother 66 ⚠** · and 42 ⚠ · **father 64 ⚠** · were 56 ⚠ · **there 7 ⚠** · **with 39 ⚠** · **them 34 ⚠** |
| s03_kokoro_bf_emma | en-GB | Please 88 · sit 60 ⚠ · in 88 · this 87 · seat 80 · and 52 ⚠ · fill 93 · the 94 · sheet 76 |
| s03_kokoro_bm_george | en-GB | Please 86 · sit 90 · in 90 · this 90 · seat 79 · and 83 · fill 90 · the 93 · sheet 83 |
| s03_synerr_bf_emma | en-GB | Please 86 · **sit 40 ⚠** · **in 88** · **this 64 ⚠** · seat 72 · and 45 ⚠ · **fill 85** · the 94 · sheet 45 ⚠ |
| s03_synerr_bm_george | en-GB | Please 41 ⚠ · **sit 39 ⚠** · **in 91** · **this 84** · seat 82 · and 84 · **fill 69 ⚠** · the 93 · sheet 82 |
| s04_kokoro_bf_emma | en-GB | The 91 · ship 90 · will 86 · leave 88 · in 93 · fifteen 88 · minutes 75 |
| s04_kokoro_bm_george | en-GB | The 94 · ship 92 · will 90 · leave 29 ⚠ · in 94 · fifteen 89 · minutes 65 ⚠ |
| s04_synerr_bf_emma | en-GB | The 91 · **ship 36 ⚠** · **will 89** · leave 84 · **in 92** · fifteen 86 · **minutes 45 ⚠** |
| s04_synerr_bm_george | en-GB | The 94 · **ship 35 ⚠** · **will 86** · leave 28 ⚠ · **in 93** · fifteen 83 · **minutes 40 ⚠** |
| s05_kokoro_bf_emma | en-GB | The 93 · black 74 · cat 33 ⚠ · sat 71 · on 29 ⚠ · a 88 · bag 72 |
| s05_kokoro_bm_george | en-GB | The 91 · black 80 · cat 58 ⚠ · sat 73 · on 30 ⚠ · a 91 · bag 79 |
| s05_synerr_bf_emma | en-GB | The 92 · **black 76** · **cat 60 ⚠** · **sat 46 ⚠** · on 30 ⚠ · a 90 · **bag 62 ⚠** |
| s05_synerr_bm_george | en-GB | The 90 · **black 73** · **cat 70 ⚠** · **sat 46 ⚠** · on 30 ⚠ · a 91 · **bag 55 ⚠** |
| s06_kokoro_bf_emma | en-GB | That 78 · man 78 · has 52 ⚠ · a 88 · bad 69 ⚠ · habit 77 |
| s06_kokoro_bm_george | en-GB | That 79 · man 80 · has 58 ⚠ · a 86 · bad 75 · habit 82 |
| s06_synerr_bf_emma | en-GB | **That 72** · **man 40 ⚠** · **has 56 ⚠** · a 90 · **bad 63 ⚠** · **habit 72** |
| s06_synerr_bm_george | en-GB | **That 78** · **man 63 ⚠** · **has 48 ⚠** · a 90 · **bad 54 ⚠** · **habit 70** |
| s07_kokoro_bf_emma | en-GB | Harry 74 · has 54 ⚠ · a 90 · huge 76 · house 71 · on 31 ⚠ · the 88 · hill 90 |
| s07_kokoro_bm_george | en-GB | Harry 78 · has 54 ⚠ · a 92 · huge 65 ⚠ · house 70 ⚠ · on 30 ⚠ · the 90 · hill 89 |
| s07_synerr_bf_emma | en-GB | **Harry 42 ⚠** · **has 16 ⚠** · a 78 · **huge 27 ⚠** · **house 65 ⚠** · on 28 ⚠ · the 88 · **hill 46 ⚠** |
| s07_synerr_bm_george | en-GB | **Harry 33 ⚠** · **has 22 ⚠** · a 74 · **huge 23 ⚠** · **house 45 ⚠** · on 30 ⚠ · the 88 · **hill 54 ⚠** |
| s08_kokoro_bf_emma | en-GB | He 90 · hopes 75 · to 89 · have 71 · his 79 · own 66 ⚠ · home 72 |
| s08_kokoro_bm_george | en-GB | He 85 · hopes 81 · to 87 · have 82 · his 63 ⚠ · own 70 · home 74 |
| s08_synerr_bf_emma | en-GB | **He 84** · **hopes 71** · to 81 · **have 63 ⚠** · **his 30 ⚠** · own 64 ⚠ · **home 45 ⚠** |
| s08_synerr_bm_george | en-GB | **He 82** · **hopes 79** · to 53 ⚠ · **have 73** · **his 78** · own 75 · **home 58 ⚠** |
| s09_kokoro_bf_emma | en-GB | I 90 · want 41 ⚠ · to 90 · go 67 ⚠ · to 83 · the 84 · station 81 · at 64 ⚠ · seven 85 |
| s09_kokoro_bm_george | en-GB | I 92 · want 40 ⚠ · to 90 · go 71 · to 82 · the 90 · station 84 · at 76 · seven 85 |
| s09_synerr_bf_emma | en-GB | I 90 · want 41 ⚠ · **to 88** · go 70 · **to 84** · **the 52 ⚠** · **station 50 ⚠** · at 54 ⚠ · **seven 83** |
| s09_synerr_bm_george | en-GB | I 92 · want 40 ⚠ · **to 84** · go 72 · **to 50 ⚠** · **the 37 ⚠** · **station 75** · at 78 · **seven 85** |
| s10_kokoro_bf_emma | en-GB | The 91 · doctor 40 ⚠ · told 74 · us 66 ⚠ · about 65 ⚠ · the 87 · problem 42 ⚠ |
| s10_kokoro_bm_george | en-GB | The 91 · doctor 37 ⚠ · told 77 · us 56 ⚠ · about 70 · the 93 · problem 43 ⚠ |
| s10_synerr_bf_emma | en-GB | **The 83** · **doctor 30 ⚠** · told 74 · us 62 ⚠ · **about 68 ⚠** · **the 39 ⚠** · **problem 39 ⚠** |
| s10_synerr_bm_george | en-GB | **The 92** · **doctor 35 ⚠** · told 74 · us 56 ⚠ · **about 69 ⚠** · **the 60 ⚠** · **problem 40 ⚠** |
