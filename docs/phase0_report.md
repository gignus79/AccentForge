# AccentForge, Fase 0: report spike fonetico

Generato automaticamente da `scripts/evaluate_spike.py` il 2026-12-12 21:46.
Scorer `0.2.0+n1`, modello acustico `facebook/wav2vec2-lv-60-espeak-cv-ft`.
Parametri: llr_offset=0.0, llr_scale=2.0, min_blend=0.5, soglie verde=70.0 / giallo=45.0.

## Criteri go/no-go (PRD §10)

| Criterio | Risultato | Esito |
|---|---|---|
| Audio Kokoro: media ≥ soglia verde (70.0) | 13% of 304 words · mean score 81.5 · 40 clips | PASS |
| Errori voluti (registrazioni utente) segnalati ≥ 70% | 84% of 94 words · mean score 44.9 · 20 clips | PASS |
| Falsi allarmi su registrazioni utente corrette ≤ 20% | 40% of 152 words · mean score 67.1 · 20 clips | FAIL |
| *Proxy:* errori sintetici Kokoro segnalati ≥ 70% | 56% of 188 words · mean score 67.8 · 40 clips | FAIL |
| *Proxy:* falsi allarmi su Kokoro ≤ 20% | 13% of 304 words · mean score 81.5 · 40 clips | PASS |

## Per accento

- `kokoro_false_alarm[en-US]`: 10% of 152 words · mean score 82.9 · 20 clips
- `synerr_detection[en-US]`: 51% of 94 words · mean score 70.9 · 20 clips
- `user_false_alarm[en-US]`: 40% of 152 words · mean score 67.1 · 20 clips
- `user_detection[en-US]`: 84% of 94 words · mean score 44.9 · 20 clips
- `kokoro_false_alarm[en-GB]`: 16% of 152 words · mean score 80.1 · 20 clips
- `synerr_detection[en-GB]`: 62% of 94 words · mean score 64.6 · 20 clips
- `user_false_alarm[en-GB]`: n/a (no clips)
- `user_detection[en-GB]`: n/a (no clips)

## Latenza e memoria

- Caricamento scorer (modello + warmup): 4.7 s
- Scoring per frase (a caldo): mediana 67 ms, p95 99 ms
- Whisper large-v3-turbo per frase: mediana 1247 ms
- RSS di picco del processo: 1343 MB

## Dettaglio parole

| clip | accent | words (score; **bold** = intended error, ⚠ = flagged) |
|---|---|---|
| s01_kokoro_af_heart | en-US | I 88 · think 85 · three 87 · things 88 · are 78 · worth 77 · thinking 80 · about 85 |
| s01_kokoro_am_michael | en-US | I 89 · think 79 · three 85 · things 87 · are 77 · worth 76 · thinking 73 · about 86 |
| s01_synerr_af_heart | en-US | I 91 · **think 32 ⚠** · **three 30 ⚠** · **things 33 ⚠** · are 79 · **worth 31 ⚠** · **thinking 40 ⚠** · about 83 |
| s01_synerr_am_michael | en-US | I 90 · **think 63 ⚠** · **three 31 ⚠** · **things 54 ⚠** · are 78 · **worth 68 ⚠** · **thinking 74** · about 82 |
| s01_ok_1 | en-US | I 92 · think 87 · three 71 · things 91 · are 71 · worth 78 · thinking 44 ⚠ · about 84 |
| s01_ok_2 | en-US | I 89 · think 82 · three 81 · things 88 · are 69 ⚠ · worth 75 · thinking 50 ⚠ · about 86 |
| s01_err_1 | en-US | I 93 · **think 75** · **three 30 ⚠** · **things 60 ⚠** · are 49 ⚠ · **worth 41 ⚠** · **thinking 48 ⚠** · about 86 |
| s01_err_2 | en-US | I 92 · **think 51 ⚠** · **three 31 ⚠** · **things 32 ⚠** · are 17 ⚠ · **worth 23 ⚠** · **thinking 37 ⚠** · about 84 |
| s02_kokoro_af_heart | en-US | My 92 · brother 78 · and 70 · father 83 · were 79 · there 67 ⚠ · with 85 · them 76 |
| s02_kokoro_am_michael | en-US | My 92 · brother 80 · and 76 · father 83 · were 80 · there 62 ⚠ · with 91 · them 80 |
| s02_synerr_af_heart | en-US | My 87 · **brother 60 ⚠** · and 83 · **father 58 ⚠** · were 81 · **there 12 ⚠** · **with 24 ⚠** · **them 48 ⚠** |
| s02_synerr_am_michael | en-US | My 93 · **brother 77** · and 87 · **father 79** · were 78 · **there 14 ⚠** · **with 18 ⚠** · **them 43 ⚠** |
| s02_ok_1 | en-US | My 76 · brother 80 · and 49 ⚠ · father 70 ⚠ · were 74 · there 45 ⚠ · with 70 · them 69 ⚠ |
| s02_ok_2 | en-US | My 79 · brother 85 · and 90 · father 71 · were 68 ⚠ · there 43 ⚠ · with 76 · them 84 |
| s02_err_1 | en-US | My 93 · **brother 27 ⚠** · and 43 ⚠ · **father 24 ⚠** · were 13 ⚠ · **there 7 ⚠** · **with 11 ⚠** · **them 30 ⚠** |
| s02_err_2 | en-US | My 92 · **brother 29 ⚠** · and 49 ⚠ · **father 22 ⚠** · were 10 ⚠ · **there 9 ⚠** · **with 14 ⚠** · **them 27 ⚠** |
| s03_kokoro_af_heart | en-US | Please 88 · sit 74 · in 93 · this 32 ⚠ · seat 88 · and 89 · fill 91 · the 97 · sheet 86 |
| s03_kokoro_am_michael | en-US | Please 74 · sit 76 · in 90 · this 57 ⚠ · seat 89 · and 87 · fill 89 · the 95 · sheet 88 |
| s03_synerr_af_heart | en-US | Please 86 · **sit 35 ⚠** · **in 90** · **this 86** · seat 85 · and 85 · **fill 52 ⚠** · the 96 · sheet 87 |
| s03_synerr_am_michael | en-US | Please 81 · **sit 34 ⚠** · **in 91** · **this 88** · seat 86 · and 82 · **fill 36 ⚠** · the 96 · sheet 87 |
| s03_ok_1 | en-US | Please 35 ⚠ · sit 68 ⚠ · in 64 ⚠ · this 11 ⚠ · seat 59 ⚠ · and 56 ⚠ · fill 48 ⚠ · the 73 · sheet 75 |
| s03_ok_2 | en-US | Please 83 · sit 74 · in 80 · this 33 ⚠ · seat 85 · and 79 · fill 43 ⚠ · the 86 · sheet 80 |
| s03_err_1 | en-US | Please 60 ⚠ · **sit 48 ⚠** · **in 89** · **this 61 ⚠** · seat 77 · and 83 · **fill 58 ⚠** · the 84 · sheet 34 ⚠ |
| s03_err_2 | en-US | Please 90 · **sit 34 ⚠** · **in 94** · **this 85** · seat 89 · and 85 · **fill 17 ⚠** · the 91 · sheet 35 ⚠ |
| s04_kokoro_af_heart | en-US | The 94 · ship 90 · will 68 ⚠ · leave 94 · in 92 · fifteen 88 · minutes 74 |
| s04_kokoro_am_michael | en-US | The 95 · ship 92 · will 78 · leave 94 · in 94 · fifteen 90 · minutes 83 |
| s04_synerr_af_heart | en-US | The 94 · **ship 32 ⚠** · **will 79** · leave 91 · **in 93** · fifteen 89 · **minutes 80** |
| s04_synerr_am_michael | en-US | The 95 · **ship 31 ⚠** · **will 83** · leave 93 · **in 95** · fifteen 89 · **minutes 84** |
| s04_ok_1 | en-US | The 81 · ship 73 · will 90 · leave 21 ⚠ · in 36 ⚠ · fifteen 68 ⚠ · minutes 79 |
| s04_ok_2 | en-US | The 91 · ship 86 · will 87 · leave 55 ⚠ · in 19 ⚠ · fifteen 36 ⚠ · minutes 74 |
| s04_err_1 | en-US | The 75 · **ship 38 ⚠** · **will 52 ⚠** · leave 86 · **in 62 ⚠** · fifteen 36 ⚠ · **minutes 24 ⚠** |
| s04_err_2 | en-US | The 85 · **ship 45 ⚠** · **will 43 ⚠** · leave 89 · **in 42 ⚠** · fifteen 14 ⚠ · **minutes 21 ⚠** |
| s05_kokoro_af_heart | en-US | The 93 · black 85 · cat 90 · sat 80 · on 87 · a 90 · bag 74 |
| s05_kokoro_am_michael | en-US | The 94 · black 85 · cat 87 · sat 76 · on 77 · a 92 · bag 80 |
| s05_synerr_af_heart | en-US | The 94 · **black 87** · **cat 87** · **sat 47 ⚠** · on 79 · a 89 · **bag 52 ⚠** |
| s05_synerr_am_michael | en-US | The 94 · **black 88** · **cat 85** · **sat 35 ⚠** · on 82 · a 90 · **bag 58 ⚠** |
| s05_ok_1 | en-US | The 94 · black 85 · cat 86 · sat 58 ⚠ · on 80 · a 89 · bag 36 ⚠ |
| s05_ok_2 | en-US | The 93 · black 85 · cat 83 · sat 57 ⚠ · on 79 · a 82 · bag 37 ⚠ |
| s05_err_1 | en-US | The 86 · **black 70** · **cat 66 ⚠** · **sat 33 ⚠** · on 81 · a 73 · **bag 33 ⚠** |
| s05_err_2 | en-US | The 91 · **black 77** · **cat 85** · **sat 36 ⚠** · on 82 · a 86 · **bag 5 ⚠** |
| s06_kokoro_af_heart | en-US | That 88 · man 83 · has 71 · a 93 · bad 87 · habit 88 |
| s06_kokoro_am_michael | en-US | That 88 · man 65 ⚠ · has 76 · a 93 · bad 86 · habit 85 |
| s06_synerr_af_heart | en-US | **That 82** · **man 89** · **has 72** · a 92 · **bad 91** · **habit 88** |
| s06_synerr_am_michael | en-US | **That 74** · **man 77** · **has 67 ⚠** · a 89 · **bad 87** · **habit 83** |
| s06_ok_1 | en-US | That 14 ⚠ · man 30 ⚠ · has 15 ⚠ · a 58 ⚠ · bad 62 ⚠ · habit 56 ⚠ |
| s06_ok_2 | en-US | That 63 ⚠ · man 84 · has 62 ⚠ · a 88 · bad 86 · habit 65 ⚠ |
| s06_err_1 | en-US | **That 26 ⚠** · **man 48 ⚠** · **has 17 ⚠** · a 11 ⚠ · **bad 40 ⚠** · **habit 17 ⚠** |
| s06_err_2 | en-US | **That 12 ⚠** · **man 41 ⚠** · **has 16 ⚠** · a 11 ⚠ · **bad 32 ⚠** · **habit 15 ⚠** |
| s07_kokoro_af_heart | en-US | Harry 58 ⚠ · has 62 ⚠ · a 94 · huge 71 · house 78 · on 79 · the 89 · hill 86 |
| s07_kokoro_am_michael | en-US | Harry 55 ⚠ · has 75 · a 93 · huge 63 ⚠ · house 80 · on 79 · the 91 · hill 86 |
| s07_synerr_af_heart | en-US | **Harry 24 ⚠** · **has 23 ⚠** · a 92 · **huge 27 ⚠** · **house 26 ⚠** · on 74 · the 88 · **hill 56 ⚠** |
| s07_synerr_am_michael | en-US | **Harry 23 ⚠** · **has 22 ⚠** · a 89 · **huge 27 ⚠** · **house 29 ⚠** · on 85 · the 89 · **hill 36 ⚠** |
| s07_ok_1 | en-US | Harry 51 ⚠ · has 26 ⚠ · a 93 · huge 68 ⚠ · house 61 ⚠ · on 65 ⚠ · the 17 ⚠ · hill 57 ⚠ |
| s07_ok_2 | en-US | Harry 66 ⚠ · has 73 · a 90 · huge 29 ⚠ · house 79 · on 69 ⚠ · the 8 ⚠ · hill 87 |
| s07_err_1 | en-US | **Harry 10 ⚠** · **has 13 ⚠** · a 62 ⚠ · **huge 25 ⚠** · **house 16 ⚠** · on 79 · the 42 ⚠ · **hill 18 ⚠** |
| s07_err_2 | en-US | **Harry 12 ⚠** · **has 16 ⚠** · a 7 ⚠ · **huge 29 ⚠** · **house 17 ⚠** · on 39 ⚠ · the 10 ⚠ · **hill 24 ⚠** |
| s08_kokoro_af_heart | en-US | He 94 · hopes 86 · to 91 · have 86 · his 73 · own 82 · home 88 |
| s08_kokoro_am_michael | en-US | He 91 · hopes 83 · to 86 · have 86 · his 69 ⚠ · own 88 · home 89 |
| s08_synerr_af_heart | en-US | **He 89** · **hopes 83** · to 61 ⚠ · **have 83** · **his 77** · own 72 · **home 55 ⚠** |
| s08_synerr_am_michael | en-US | **He 87** · **hopes 61 ⚠** · to 61 ⚠ · **have 59 ⚠** · **his 62 ⚠** · own 86 · **home 85** |
| s08_ok_1 | en-US | He 80 · hopes 74 · to 80 · have 59 ⚠ · his 30 ⚠ · own 20 ⚠ · home 69 ⚠ |
| s08_ok_2 | en-US | He 88 · hopes 84 · to 89 · have 79 · his 13 ⚠ · own 16 ⚠ · home 72 |
| s08_err_1 | en-US | **He 27 ⚠** · **hopes 21 ⚠** · to 22 ⚠ · **have 8 ⚠** · **his 9 ⚠** · own 26 ⚠ · **home 20 ⚠** |
| s08_err_2 | en-US | **He 32 ⚠** · **hopes 20 ⚠** · to 32 ⚠ · **have 12 ⚠** · **his 15 ⚠** · own 23 ⚠ · **home 17 ⚠** |
| s09_kokoro_af_heart | en-US | I 88 · want 66 ⚠ · to 84 · go 84 · to 83 · the 94 · station 93 · at 91 · seven 91 |
| s09_kokoro_am_michael | en-US | I 88 · want 63 ⚠ · to 88 · go 85 · to 82 · the 95 · station 93 · at 87 · seven 91 |
| s09_synerr_af_heart | en-US | I 87 · want 67 ⚠ · **to 86** · go 84 · **to 91** · **the 92** · **station 50 ⚠** · at 84 · **seven 91** |
| s09_synerr_am_michael | en-US | I 88 · want 59 ⚠ · **to 88** · go 86 · **to 75** · **the 92** · **station 43 ⚠** · at 78 · **seven 89** |
| s09_ok_1 | en-US | I 78 · want 32 ⚠ · to 32 ⚠ · go 75 · to 84 · the 82 · station 91 · at 6 ⚠ · seven 79 |
| s09_ok_2 | en-US | I 74 · want 30 ⚠ · to 26 ⚠ · go 81 · to 68 ⚠ · the 86 · station 87 · at 87 · seven 88 |
| s09_err_1 | en-US | I 77 · want 45 ⚠ · **to 53 ⚠** · go 80 · **to 36 ⚠** · **the 80** · **station 78** · at 75 · **seven 84** |
| s09_err_2 | en-US | I 77 · want 58 ⚠ · **to 61 ⚠** · go 84 · **to 43 ⚠** · **the 87** · **station 87** · at 86 · **seven 89** |
| s10_kokoro_af_heart | en-US | The 92 · doctor 77 · told 81 · us 67 ⚠ · about 77 · the 78 · problem 81 |
| s10_kokoro_am_michael | en-US | The 93 · doctor 78 · told 83 · us 63 ⚠ · about 80 · the 87 · problem 84 |
| s10_synerr_af_heart | en-US | **The 91** · **doctor 54 ⚠** · told 80 · us 66 ⚠ · **about 84** · **the 55 ⚠** · **problem 81** |
| s10_synerr_am_michael | en-US | **The 86** · **doctor 61 ⚠** · told 80 · us 55 ⚠ · **about 84** · **the 38 ⚠** · **problem 82** |
| s10_ok_1 | en-US | The 85 · doctor 75 · told 79 · us 62 ⚠ · about 82 · the 92 · problem 73 |
| s10_ok_2 | en-US | The 88 · doctor 77 · told 80 · us 79 · about 79 · the 89 · problem 73 |
| s10_err_1 | en-US | **The 7 ⚠** · **doctor 22 ⚠** · told 59 ⚠ · us 19 ⚠ · **about 22 ⚠** · **the 4 ⚠** · **problem 24 ⚠** |
| s10_err_2 | en-US | **The 79** · **doctor 20 ⚠** · told 70 · us 43 ⚠ · **about 60 ⚠** · **the 89** · **problem 54 ⚠** |
| s01_kokoro_bf_emma | en-GB | I 93 · think 85 · three 89 · things 89 · are 26 ⚠ · worth 79 · thinking 74 · about 85 |
| s01_kokoro_bm_george | en-GB | I 91 · think 80 · three 88 · things 91 · are 50 ⚠ · worth 81 · thinking 79 · about 86 |
| s01_synerr_bf_emma | en-GB | I 94 · **think 30 ⚠** · **three 31 ⚠** · **things 35 ⚠** · are 34 ⚠ · **worth 32 ⚠** · **thinking 40 ⚠** · about 86 |
| s01_synerr_bm_george | en-GB | I 92 · **think 37 ⚠** · **three 32 ⚠** · **things 40 ⚠** · are 53 ⚠ · **worth 12 ⚠** · **thinking 46 ⚠** · about 86 |
| s02_kokoro_bf_emma | en-GB | My 92 · brother 57 ⚠ · and 86 · father 62 ⚠ · were 82 · there 33 ⚠ · with 84 · them 64 ⚠ |
| s02_kokoro_bm_george | en-GB | My 91 · brother 56 ⚠ · and 71 · father 59 ⚠ · were 38 ⚠ · there 25 ⚠ · with 86 · them 81 |
| s02_synerr_bf_emma | en-GB | My 93 · **brother 35 ⚠** · and 73 · **father 33 ⚠** · were 75 · **there 2 ⚠** · **with 28 ⚠** · **them 29 ⚠** |
| s02_synerr_bm_george | en-GB | My 92 · **brother 44 ⚠** · and 83 · **father 37 ⚠** · were 80 · **there 3 ⚠** · **with 7 ⚠** · **them 31 ⚠** |
| s03_kokoro_bf_emma | en-GB | Please 87 · sit 76 · in 94 · this 89 · seat 85 · and 89 · fill 90 · the 96 · sheet 86 |
| s03_kokoro_bm_george | en-GB | Please 33 ⚠ · sit 87 · in 95 · this 45 ⚠ · seat 87 · and 92 · fill 90 · the 95 · sheet 86 |
| s03_synerr_bf_emma | en-GB | Please 81 · **sit 40 ⚠** · **in 94** · **this 60 ⚠** · seat 76 · and 89 · **fill 49 ⚠** · the 95 · sheet 80 |
| s03_synerr_bm_george | en-GB | Please 29 ⚠ · **sit 36 ⚠** · **in 94** · **this 61 ⚠** · seat 85 · and 91 · **fill 81** · the 95 · sheet 81 |
| s04_kokoro_bf_emma | en-GB | The 94 · ship 89 · will 80 · leave 93 · in 93 · fifteen 89 · minutes 85 |
| s04_kokoro_bm_george | en-GB | The 94 · ship 90 · will 84 · leave 70 ⚠ · in 94 · fifteen 87 · minutes 83 |
| s04_synerr_bf_emma | en-GB | The 93 · **ship 31 ⚠** · **will 83** · leave 89 · **in 94** · fifteen 87 · **minutes 81** |
| s04_synerr_bm_george | en-GB | The 93 · **ship 34 ⚠** · **will 90** · leave 31 ⚠ · **in 93** · fifteen 85 · **minutes 84** |
| s05_kokoro_bf_emma | en-GB | The 93 · black 88 · cat 87 · sat 84 · on 28 ⚠ · a 89 · bag 86 |
| s05_kokoro_bm_george | en-GB | The 94 · black 88 · cat 90 · sat 78 · on 27 ⚠ · a 88 · bag 73 |
| s05_synerr_bf_emma | en-GB | The 93 · **black 86** · **cat 84** · **sat 29 ⚠** · on 28 ⚠ · a 88 · **bag 48 ⚠** |
| s05_synerr_bm_george | en-GB | The 92 · **black 87** · **cat 88** · **sat 69 ⚠** · on 27 ⚠ · a 87 · **bag 35 ⚠** |
| s06_kokoro_bf_emma | en-GB | That 84 · man 92 · has 75 · a 94 · bad 86 · habit 89 |
| s06_kokoro_bm_george | en-GB | That 89 · man 92 · has 80 · a 93 · bad 87 · habit 90 |
| s06_synerr_bf_emma | en-GB | **That 76** · **man 71** · **has 69 ⚠** · a 93 · **bad 87** · **habit 85** |
| s06_synerr_bm_george | en-GB | **That 77** · **man 86** · **has 64 ⚠** · a 93 · **bad 85** · **habit 79** |
| s07_kokoro_bf_emma | en-GB | Harry 84 · has 76 · a 94 · huge 71 · house 86 · on 27 ⚠ · the 85 · hill 93 |
| s07_kokoro_bm_george | en-GB | Harry 82 · has 83 · a 93 · huge 71 · house 80 · on 27 ⚠ · the 91 · hill 89 |
| s07_synerr_bf_emma | en-GB | **Harry 45 ⚠** · **has 15 ⚠** · a 88 · **huge 26 ⚠** · **house 31 ⚠** · on 26 ⚠ · the 81 · **hill 69 ⚠** |
| s07_synerr_bm_george | en-GB | **Harry 54 ⚠** · **has 21 ⚠** · a 92 · **huge 28 ⚠** · **house 22 ⚠** · on 28 ⚠ · the 91 · **hill 67 ⚠** |
| s08_kokoro_bf_emma | en-GB | He 93 · hopes 91 · to 93 · have 74 · his 83 · own 87 · home 88 |
| s08_kokoro_bm_george | en-GB | He 94 · hopes 90 · to 92 · have 89 · his 65 ⚠ · own 88 · home 90 |
| s08_synerr_bf_emma | en-GB | **He 92** · **hopes 41 ⚠** · to 66 ⚠ · **have 53 ⚠** · **his 50 ⚠** · own 87 · **home 88** |
| s08_synerr_bm_george | en-GB | **He 90** · **hopes 78** · to 60 ⚠ · **have 53 ⚠** · **his 83** · own 87 · **home 90** |
| s09_kokoro_bf_emma | en-GB | I 91 · want 40 ⚠ · to 80 · go 83 · to 90 · the 94 · station 85 · at 85 · seven 93 |
| s09_kokoro_bm_george | en-GB | I 90 · want 38 ⚠ · to 86 · go 86 · to 89 · the 95 · station 93 · at 87 · seven 93 |
| s09_synerr_bf_emma | en-GB | I 91 · want 40 ⚠ · **to 91** · go 84 · **to 88** · **the 50 ⚠** · **station 53 ⚠** · at 82 · **seven 91** |
| s09_synerr_bm_george | en-GB | I 91 · want 40 ⚠ · **to 93** · go 86 · **to 75** · **the 39 ⚠** · **station 61 ⚠** · at 90 · **seven 89** |
| s10_kokoro_bf_emma | en-GB | The 93 · doctor 37 ⚠ · told 85 · us 77 · about 80 · the 93 · problem 43 ⚠ |
| s10_kokoro_bm_george | en-GB | The 94 · doctor 35 ⚠ · told 83 · us 67 ⚠ · about 81 · the 95 · problem 44 ⚠ |
| s10_synerr_bf_emma | en-GB | **The 58 ⚠** · **doctor 32 ⚠** · told 82 · us 72 · **about 81** · **the 31 ⚠** · **problem 43 ⚠** |
| s10_synerr_bm_george | en-GB | **The 74** · **doctor 32 ⚠** · told 83 · us 61 ⚠ · **about 82** · **the 37 ⚠** · **problem 42 ⚠** |
