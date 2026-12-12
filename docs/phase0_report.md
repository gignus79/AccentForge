# AccentForge, Fase 0: report spike fonetico

Generato automaticamente da `scripts/evaluate_spike.py` il 2026-12-12 21:38.
Scorer `0.2.0+n1`, modello acustico `facebook/wav2vec2-lv-60-espeak-cv-ft`.
Parametri: llr_offset=0.0, llr_scale=1.0, min_blend=0.3, soglie verde=55.0 / giallo=45.0.

## Criteri go/no-go (PRD §10)

| Criterio | Risultato | Esito |
|---|---|---|
| Audio Kokoro: media ≥ soglia verde (55.0) | 5% of 304 words · mean score 91.6 · 40 clips | PASS |
| Errori voluti (registrazioni utente) segnalati ≥ 70% | 71% of 94 words · mean score 49.2 · 20 clips | PASS |
| Falsi allarmi su registrazioni utente corrette ≤ 20% | 20% of 152 words · mean score 76.2 · 20 clips | PASS |
| *Proxy:* errori sintetici Kokoro segnalati ≥ 70% | 39% of 188 words · mean score 76.6 · 40 clips | FAIL |
| *Proxy:* falsi allarmi su Kokoro ≤ 20% | 5% of 304 words · mean score 91.6 · 40 clips | PASS |

## Per accento

- `kokoro_false_alarm[en-US]`: 1% of 152 words · mean score 93.5 · 20 clips
- `synerr_detection[en-US]`: 34% of 94 words · mean score 80.0 · 20 clips
- `user_false_alarm[en-US]`: 20% of 152 words · mean score 76.2 · 20 clips
- `user_detection[en-US]`: 71% of 94 words · mean score 49.2 · 20 clips
- `kokoro_false_alarm[en-GB]`: 10% of 152 words · mean score 89.8 · 20 clips
- `synerr_detection[en-GB]`: 45% of 94 words · mean score 73.1 · 20 clips
- `user_false_alarm[en-GB]`: n/a (no clips)
- `user_detection[en-GB]`: n/a (no clips)

## Latenza e memoria

- Caricamento scorer (modello + warmup): 4.9 s
- Scoring per frase (a caldo): mediana 65 ms, p95 105 ms
- Whisper: non misurato (usa --asr)
- RSS di picco del processo: 649 MB

## Dettaglio parole

| clip | accent | words (score; **bold** = intended error, ⚠ = flagged) |
|---|---|---|
| s01_kokoro_af_heart | en-US | I 98 · think 97 · three 98 · things 98 · are 92 · worth 91 · thinking 95 · about 97 |
| s01_kokoro_am_michael | en-US | I 98 · think 93 · three 97 · things 98 · are 92 · worth 91 · thinking 88 · about 98 |
| s01_synerr_af_heart | en-US | I 99 · **think 47 ⚠** · **three 44 ⚠** · **things 48 ⚠** · are 93 · **worth 39 ⚠** · **thinking 55 ⚠** · about 96 |
| s01_synerr_am_michael | en-US | I 99 · **think 73** · **three 44 ⚠** · **things 58** · are 92 · **worth 81** · **thinking 88** · about 96 |
| s01_ok_1 | en-US | I 99 · think 98 · three 86 · things 99 · are 85 · worth 92 · thinking 57 · about 97 |
| s01_ok_2 | en-US | I 98 · think 95 · three 94 · things 98 · are 84 · worth 88 · thinking 55 · about 98 |
| s01_err_1 | en-US | I 99 · **think 90** · **three 41 ⚠** · **things 70** · are 48 ⚠ · **worth 37 ⚠** · **thinking 54 ⚠** · about 98 |
| s01_err_2 | en-US | I 99 · **think 57** · **three 37 ⚠** · **things 39 ⚠** · are 4 ⚠ · **worth 22 ⚠** · **thinking 44 ⚠** · about 96 |
| s02_kokoro_af_heart | en-US | My 99 · brother 92 · and 83 · father 96 · were 93 · there 79 · with 97 · them 90 |
| s02_kokoro_am_michael | en-US | My 99 · brother 94 · and 90 · father 96 · were 93 · there 70 · with 99 · them 93 |
| s02_synerr_af_heart | en-US | My 98 · **brother 69** · and 96 · **father 64** · were 94 · **there 14 ⚠** · **with 27 ⚠** · **them 48 ⚠** |
| s02_synerr_am_michael | en-US | My 99 · **brother 91** · and 98 · **father 93** · were 92 · **there 14 ⚠** · **with 21 ⚠** · **them 42 ⚠** |
| s02_ok_1 | en-US | My 97 · brother 74 · and 57 · father 92 · were 88 · there 56 · with 87 · them 96 |
| s02_ok_2 | en-US | My 97 · brother 90 · and 93 · father 92 · were 41 ⚠ · there 49 ⚠ · with 89 · them 92 |
| s02_err_1 | en-US | My 0 ⚠ · **brother 0 ⚠** · and 0 ⚠ · **father 0 ⚠** · were 0 ⚠ · **there 0 ⚠** · **with 0 ⚠** · **them 0 ⚠** |
| s02_err_2 | en-US | My 99 · **brother 41 ⚠** · and 98 · **father 37 ⚠** · were 12 ⚠ · **there 42 ⚠** · **with 62** · **them 93** |
| s03_kokoro_af_heart | en-US | Please 98 · sit 88 · in 99 · this 42 ⚠ · seat 98 · and 98 · fill 99 · the 100 · sheet 98 |
| s03_kokoro_am_michael | en-US | Please 87 · sit 90 · in 99 · this 63 · seat 98 · and 98 · fill 98 · the 100 · sheet 98 |
| s03_synerr_af_heart | en-US | Please 97 · **sit 35 ⚠** · **in 99** · **this 97** · seat 97 · and 97 · **fill 53 ⚠** · the 100 · sheet 98 |
| s03_synerr_am_michael | en-US | Please 95 · **sit 33 ⚠** · **in 99** · **this 98** · seat 97 · and 96 · **fill 37 ⚠** · the 100 · sheet 98 |
| s03_ok_1 | en-US | Please 32 ⚠ · sit 82 · in 77 · this 13 ⚠ · seat 68 · and 65 · fill 48 ⚠ · the 88 · sheet 90 |
| s03_ok_2 | en-US | Please 96 · sit 89 · in 94 · this 42 ⚠ · seat 97 · and 94 · fill 43 ⚠ · the 98 · sheet 94 |
| s03_err_1 | en-US | Please 72 · **sit 50 ⚠** · **in 99** · **this 70** · seat 91 · and 96 · **fill 62** · the 96 · sheet 51 ⚠ |
| s03_err_2 | en-US | Please 99 · **sit 36 ⚠** · **in 100** · **this 97** · seat 98 · and 97 · **fill 18 ⚠** · the 99 · sheet 51 ⚠ |
| s04_kokoro_af_heart | en-US | The 100 · ship 99 · will 78 · leave 100 · in 99 · fifteen 98 · minutes 88 |
| s04_kokoro_am_michael | en-US | The 100 · ship 99 · will 91 · leave 100 · in 100 · fifteen 99 · minutes 96 |
| s04_synerr_af_heart | en-US | The 100 · **ship 36 ⚠** · **will 92** · leave 99 · **in 99** · fifteen 98 · **minutes 94** |
| s04_synerr_am_michael | en-US | The 100 · **ship 36 ⚠** · **will 95** · leave 99 · **in 100** · fifteen 98 · **minutes 97** |
| s04_ok_1 | en-US | The 94 · ship 88 · will 99 · leave 19 ⚠ · in 32 ⚠ · fifteen 80 · minutes 94 |
| s04_ok_2 | en-US | The 99 · ship 97 · will 98 · leave 56 · in 7 ⚠ · fifteen 48 ⚠ · minutes 90 |
| s04_err_1 | en-US | The 90 · **ship 38 ⚠** · **will 53 ⚠** · leave 97 · **in 75** · fifteen 46 ⚠ · **minutes 25 ⚠** |
| s04_err_2 | en-US | The 97 · **ship 45 ⚠** · **will 42 ⚠** · leave 98 · **in 38 ⚠** · fifteen 20 ⚠ · **minutes 27 ⚠** |
| s05_kokoro_af_heart | en-US | The 99 · black 97 · cat 99 · sat 94 · on 97 · a 99 · bag 88 |
| s05_kokoro_am_michael | en-US | The 100 · black 97 · cat 98 · sat 90 · on 90 · a 99 · bag 94 |
| s05_synerr_af_heart | en-US | The 100 · **black 98** · **cat 98** · **sat 47 ⚠** · on 92 · a 98 · **bag 54 ⚠** |
| s05_synerr_am_michael | en-US | The 100 · **black 98** · **cat 96** · **sat 36 ⚠** · on 95 · a 99 · **bag 63** |
| s05_ok_1 | en-US | The 100 · black 97 · cat 97 · sat 63 · on 93 · a 98 · bag 49 ⚠ |
| s05_ok_2 | en-US | The 99 · black 97 · cat 96 · sat 63 · on 93 · a 95 · bag 50 ⚠ |
| s05_err_1 | en-US | The 97 · **black 81** · **cat 76** · **sat 36 ⚠** · on 94 · a 88 · **bag 36 ⚠** |
| s05_err_2 | en-US | The 99 · **black 91** · **cat 97** · **sat 37 ⚠** · on 95 · a 97 · **bag 9 ⚠** |
| s06_kokoro_af_heart | en-US | That 98 · man 95 · has 81 · a 99 · bad 98 · habit 98 |
| s06_kokoro_am_michael | en-US | That 98 · man 74 · has 89 · a 99 · bad 97 · habit 97 |
| s06_synerr_af_heart | en-US | **That 95** · **man 98** · **has 83** · a 99 · **bad 99** · **habit 98** |
| s06_synerr_am_michael | en-US | **That 87** · **man 90** · **has 76** · a 98 · **bad 98** · **habit 96** |
| s06_ok_1 | en-US | That 4 ⚠ · man 32 ⚠ · has 17 ⚠ · a 66 · bad 68 · habit 60 |
| s06_ok_2 | en-US | That 76 · man 96 · has 70 · a 98 · bad 97 · habit 75 |
| s06_err_1 | en-US | **That 18 ⚠** · **man 48 ⚠** · **has 17 ⚠** · a 2 ⚠ · **bad 40 ⚠** · **habit 14 ⚠** |
| s06_err_2 | en-US | **That 7 ⚠** · **man 41 ⚠** · **has 17 ⚠** · a 2 ⚠ · **bad 36 ⚠** · **habit 11 ⚠** |
| s07_kokoro_af_heart | en-US | Harry 65 · has 68 · a 100 · huge 86 · house 92 · on 93 · the 99 · hill 98 |
| s07_kokoro_am_michael | en-US | Harry 59 · has 89 · a 99 · huge 73 · house 94 · on 93 · the 99 · hill 97 |
| s07_synerr_af_heart | en-US | **Harry 30 ⚠** · **has 25 ⚠** · a 99 · **huge 35 ⚠** · **house 34 ⚠** · on 87 · the 98 · **hill 61** |
| s07_synerr_am_michael | en-US | **Harry 29 ⚠** · **has 26 ⚠** · a 99 · **huge 36 ⚠** · **house 35 ⚠** · on 97 · the 99 · **hill 42 ⚠** |
| s07_ok_1 | en-US | Harry 52 ⚠ · has 28 ⚠ · a 99 · huge 82 · house 70 · on 77 · the 14 ⚠ · hill 62 |
| s07_ok_2 | en-US | Harry 77 · has 86 · a 99 · huge 39 ⚠ · house 93 · on 84 · the 3 ⚠ · hill 98 |
| s07_err_1 | en-US | **Harry 8 ⚠** · **has 17 ⚠** · a 73 · **huge 34 ⚠** · **house 19 ⚠** · on 93 · the 40 ⚠ · **hill 18 ⚠** |
| s07_err_2 | en-US | **Harry 11 ⚠** · **has 18 ⚠** · a 1 ⚠ · **huge 37 ⚠** · **house 16 ⚠** · on 39 ⚠ · the 3 ⚠ · **hill 21 ⚠** |
| s08_kokoro_af_heart | en-US | He 100 · hopes 97 · to 99 · have 97 · his 86 · own 95 · home 98 |
| s08_kokoro_am_michael | en-US | He 99 · hopes 96 · to 97 · have 97 · his 81 · own 98 · home 99 |
| s08_synerr_af_heart | en-US | **He 98** · **hopes 96** · to 68 · **have 96** · **his 91** · own 84 · **home 59** |
| s08_synerr_am_michael | en-US | **He 98** · **hopes 68** · to 67 · **have 67** · **his 70** · own 97 · **home 97** |
| s08_ok_1 | en-US | He 94 · hopes 90 · to 93 · have 64 · his 22 ⚠ · own 14 ⚠ · home 81 |
| s08_ok_2 | en-US | He 98 · hopes 96 · to 98 · have 93 · his 5 ⚠ · own 7 ⚠ · home 84 |
| s08_err_1 | en-US | **He 31 ⚠** · **hopes 25 ⚠** · to 28 ⚠ · **have 1 ⚠** · **his 13 ⚠** · own 34 ⚠ · **home 18 ⚠** |
| s08_err_2 | en-US | **He 34 ⚠** · **hopes 24 ⚠** · to 31 ⚠ · **have 9 ⚠** · **his 15 ⚠** · own 11 ⚠ · **home 19 ⚠** |
| s09_kokoro_af_heart | en-US | I 98 · want 76 · to 97 · go 96 · to 96 · the 100 · station 100 · at 99 · seven 99 |
| s09_kokoro_am_michael | en-US | I 98 · want 72 · to 98 · go 97 · to 95 · the 100 · station 99 · at 98 · seven 99 |
| s09_synerr_af_heart | en-US | I 98 · want 78 · **to 97** · go 97 · **to 99** · **the 99** · **station 57** · at 96 · **seven 99** |
| s09_synerr_am_michael | en-US | I 98 · want 67 · **to 98** · go 98 · **to 89** · **the 99** · **station 54 ⚠** · at 93 · **seven 99** |
| s09_ok_1 | en-US | I 93 · want 39 ⚠ · to 30 ⚠ · go 90 · to 96 · the 96 · station 99 · at 2 ⚠ · seven 94 |
| s09_ok_2 | en-US | I 89 · want 25 ⚠ · to 20 ⚠ · go 95 · to 80 · the 97 · station 98 · at 98 · seven 98 |
| s09_err_1 | en-US | I 92 · want 50 ⚠ · **to 55** · go 95 · **to 33 ⚠** · **the 94** · **station 92** · at 90 · **seven 97** |
| s09_err_2 | en-US | I 92 · want 66 · **to 68** · go 97 · **to 39 ⚠** · **the 98** · **station 98** · at 98 · **seven 99** |
| s10_kokoro_af_heart | en-US | The 99 · doctor 91 · told 94 · us 78 · about 92 · the 92 · problem 94 |
| s10_kokoro_am_michael | en-US | The 99 · doctor 92 · told 96 · us 72 · about 94 · the 98 · problem 96 |
| s10_synerr_af_heart | en-US | **The 99** · **doctor 59** · told 93 · us 77 · **about 96** · **the 58** · **problem 94** |
| s10_synerr_am_michael | en-US | **The 97** · **doctor 69** · told 94 · us 57 · **about 96** · **the 42 ⚠** · **problem 95** |
| s10_ok_1 | en-US | The 97 · doctor 89 · told 93 · us 72 · about 95 · the 99 · problem 87 |
| s10_ok_2 | en-US | The 98 · doctor 91 · told 94 · us 94 · about 93 · the 99 · problem 86 |
| s10_err_1 | en-US | **The 1 ⚠** · **doctor 31 ⚠** · told 69 · us 23 ⚠ · **about 26 ⚠** · **the 0 ⚠** · **problem 27 ⚠** |
| s10_err_2 | en-US | **The 94** · **doctor 19 ⚠** · told 86 · us 39 ⚠ · **about 69** · **the 99** · **problem 61** |
| s01_kokoro_bf_emma | en-GB | I 99 · think 97 · three 99 · things 98 · are 11 ⚠ · worth 94 · thinking 89 · about 97 |
| s01_kokoro_bm_george | en-GB | I 99 · think 94 · three 98 · things 99 · are 50 ⚠ · worth 95 · thinking 93 · about 97 |
| s01_synerr_bf_emma | en-GB | I 100 · **think 46 ⚠** · **three 44 ⚠** · **things 48 ⚠** · are 21 ⚠ · **worth 41 ⚠** · **thinking 53 ⚠** · about 97 |
| s01_synerr_bm_george | en-GB | I 99 · **think 48 ⚠** · **three 44 ⚠** · **things 49 ⚠** · are 57 · **worth 17 ⚠** · **thinking 57** · about 98 |
| s02_kokoro_bf_emma | en-GB | My 99 · brother 66 · and 97 · father 71 · were 95 · there 46 ⚠ · with 97 · them 75 |
| s02_kokoro_bm_george | en-GB | My 99 · brother 64 · and 84 · father 66 · were 32 ⚠ · there 36 ⚠ · with 98 · them 94 |
| s02_synerr_bf_emma | en-GB | My 99 · **brother 44 ⚠** · and 87 · **father 35 ⚠** · were 89 · **there 0 ⚠** · **with 38 ⚠** · **them 35 ⚠** |
| s02_synerr_bm_george | en-GB | My 99 · **brother 48 ⚠** · and 96 · **father 40 ⚠** · were 94 · **there 0 ⚠** · **with 15 ⚠** · **them 36 ⚠** |
| s03_kokoro_bf_emma | en-GB | Please 98 · sit 90 · in 100 · this 98 · seat 97 · and 98 · fill 99 · the 100 · sheet 97 |
| s03_kokoro_bm_george | en-GB | Please 42 ⚠ · sit 98 · in 100 · this 48 ⚠ · seat 98 · and 99 · fill 99 · the 100 · sheet 97 |
| s03_synerr_bf_emma | en-GB | Please 95 · **sit 39 ⚠** · **in 100** · **this 66** · seat 90 · and 98 · **fill 49 ⚠** · the 100 · sheet 94 |
| s03_synerr_bm_george | en-GB | Please 33 ⚠ · **sit 37 ⚠** · **in 100** · **this 68** · seat 97 · and 99 · **fill 95** · the 100 · sheet 95 |
| s04_kokoro_bf_emma | en-GB | The 100 · ship 99 · will 93 · leave 99 · in 99 · fifteen 98 · minutes 97 |
| s04_kokoro_bm_george | en-GB | The 100 · ship 99 · will 96 · leave 80 · in 100 · fifteen 98 · minutes 96 |
| s04_synerr_bf_emma | en-GB | The 99 · **ship 36 ⚠** · **will 95** · leave 98 · **in 100** · fifteen 98 · **minutes 95** |
| s04_synerr_bm_george | en-GB | The 99 · **ship 37 ⚠** · **will 99** · leave 36 ⚠ · **in 100** · fifteen 97 · **minutes 96** |
| s05_kokoro_bf_emma | en-GB | The 99 · black 98 · cat 98 · sat 96 · on 35 ⚠ · a 98 · bag 97 |
| s05_kokoro_bm_george | en-GB | The 100 · black 98 · cat 99 · sat 93 · on 35 ⚠ · a 98 · bag 86 |
| s05_synerr_bf_emma | en-GB | The 99 · **black 97** · **cat 96** · **sat 34 ⚠** · on 35 ⚠ · a 98 · **bag 47 ⚠** |
| s05_synerr_bm_george | en-GB | The 99 · **black 97** · **cat 98** · **sat 83** · on 35 ⚠ · a 98 · **bag 37 ⚠** |
| s06_kokoro_bf_emma | en-GB | That 96 · man 99 · has 88 · a 100 · bad 97 · habit 99 |
| s06_kokoro_bm_george | en-GB | That 98 · man 99 · has 93 · a 99 · bad 98 · habit 99 |
| s06_synerr_bf_emma | en-GB | **That 90** · **man 83** · **has 80** · a 100 · **bad 98** · **habit 97** |
| s06_synerr_bm_george | en-GB | **That 90** · **man 97** · **has 72** · a 99 · **bad 97** · **habit 93** |
| s07_kokoro_bf_emma | en-GB | Harry 96 · has 89 · a 100 · huge 85 · house 97 · on 35 ⚠ · the 97 · hill 100 |
| s07_kokoro_bm_george | en-GB | Harry 95 · has 96 · a 99 · huge 85 · house 94 · on 35 ⚠ · the 99 · hill 99 |
| s07_synerr_bf_emma | en-GB | **Harry 51 ⚠** · **has 18 ⚠** · a 98 · **huge 34 ⚠** · **house 35 ⚠** · on 35 ⚠ · the 95 · **hill 80** |
| s07_synerr_bm_george | en-GB | **Harry 59** · **has 23 ⚠** · a 99 · **huge 36 ⚠** · **house 33 ⚠** · on 35 ⚠ · the 99 · **hill 77** |
| s08_kokoro_bf_emma | en-GB | He 100 · hopes 99 · to 100 · have 89 · his 96 · own 98 · home 98 |
| s08_kokoro_bm_george | en-GB | He 100 · hopes 99 · to 99 · have 98 · his 75 · own 98 · home 99 |
| s08_synerr_bf_emma | en-GB | **He 99** · **hopes 45 ⚠** · to 76 · **have 57** · **his 52 ⚠** · own 97 · **home 98** |
| s08_synerr_bm_george | en-GB | **He 99** · **hopes 92** · to 66 · **have 55** · **his 96** · own 97 · **home 99** |
| s09_kokoro_bf_emma | en-GB | I 99 · want 53 ⚠ · to 94 · go 96 · to 99 · the 100 · station 97 · at 97 · seven 99 |
| s09_kokoro_bm_george | en-GB | I 99 · want 52 ⚠ · to 97 · go 98 · to 99 · the 100 · station 99 · at 98 · seven 99 |
| s09_synerr_bf_emma | en-GB | I 99 · want 53 ⚠ · **to 99** · go 97 · **to 98** · **the 51 ⚠** · **station 59** · at 95 · **seven 99** |
| s09_synerr_bm_george | en-GB | I 99 · want 53 ⚠ · **to 99** · go 97 · **to 89** · **the 42 ⚠** · **station 69** · at 99 · **seven 98** |
| s10_kokoro_bf_emma | en-GB | The 99 · doctor 49 ⚠ · told 97 · us 91 · about 94 · the 99 · problem 60 |
| s10_kokoro_bm_george | en-GB | The 100 · doctor 47 ⚠ · told 96 · us 79 · about 95 · the 100 · problem 61 |
| s10_synerr_bf_emma | en-GB | **The 62** · **doctor 39 ⚠** · told 95 · us 85 · **about 95** · **the 40 ⚠** · **problem 56** |
| s10_synerr_bm_george | en-GB | **The 87** · **doctor 39 ⚠** · told 95 · us 69 · **about 95** · **the 41 ⚠** · **problem 57** |
