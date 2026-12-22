// The correction loop of the drill: listen, record, read the result, fix a sound, try again.
import { FIRST_SENTENCE, expect, test } from "./fixtures/mockEngine";
import { liveRegion, recordSentence, retrySentence } from "./helpers";

test("a first attempt shows the score, the words and what to fix first", async ({ page, mock }) => {
  await mock.open(page);
  await expect(page.getByText(FIRST_SENTENCE)).toBeVisible();

  await page.getByRole("button", { name: "Ascolta la voce modello" }).click();
  expect(mock.count("POST", "/tts")).toBe(1);

  await recordSentence(page);
  await expect(liveRegion(page)).toContainText("Punteggio");
  await expect(page.getByRole("img", { name: /^Punteggio della frase: \d+ su 100/ })).toBeVisible();
  await expect(page.getByText("Primo tentativo su questa frase")).toBeVisible();

  // The engine's focus list, worst sound first, opens the word it is about.
  const focus = page.getByRole("region", { name: "Da sistemare per primi" });
  await expect(focus.getByRole("button")).toHaveCount(3);
  await expect(focus.getByRole("button").first()).toContainText("think");
  await expect(focus.getByRole("button").first()).toContainText("TH sorda /θ/ di think");
  await expect(focus.getByRole("button").first()).toContainText("atteso /θ/, rilevato /t/");

  // The weakest word is already open, with its sounds and the advice for the detected mistake.
  await expect(page.getByRole("heading", { level: 3, name: "think" })).toBeVisible();
  await expect(page.getByText(/Hai fatto una T: la lingua ha chiuso il passaggio dell'aria/).first()).toBeVisible();
  await expect(page.getByText("Atteso θ, rilevato t: sostituito, 28 su 100")).toBeAttached();

  // Exercises for that sound: minimal pairs the user can listen to.
  await page.getByText("Esercizi per questo suono").first().click();
  await expect(page.getByText("Coppie da distinguere").first()).toBeVisible();
  await page.getByRole("button", { name: "Ascolta: sink" }).first().click();
  expect(mock.count("POST", "/tts")).toBe(2);

  // Claude's coaching arrives on its own.
  await expect(page.getByText("Al prossimo tentativo")).toBeVisible();

  // Another word, by click.
  await page.getByRole("list", { name: "Parole della frase" }).getByRole("button", { name: /^them/ }).click();
  await expect(page.getByRole("heading", { level: 3, name: "them" })).toBeVisible();
  await expect(page.getByText(/Hai fatto una D: la lingua ha battuto dietro i denti/).first()).toBeVisible();
});

test("trying again shows the progress, the record and, after two green attempts, mastery", async ({ page, mock }) => {
  await mock.open(page);
  await recordSentence(page);

  await retrySentence(page, mock, 2);
  await expect(page.getByText(/punti in più del tentativo precedente/)).toBeVisible();
  await expect(page.getByText("Nuovo record su questa frase")).toBeVisible();
  // The open word says how it moved since the previous attempt.
  await expect(page.getByText(/rispetto a prima/).first()).toBeVisible();

  await retrySentence(page, mock, 3);
  await retrySentence(page, mock, 4);
  await expect(page.getByText(/Frase a posto: \d tentativi verdi di fila/)).toBeVisible();
  await expect(page.getByText("Il tuo record su questa frase")).toBeVisible();
});

test("a single word can be practised on its own until it is right", async ({ page, mock }) => {
  await mock.open(page);
  await recordSentence(page);

  await page.getByRole("button", { name: "Allena solo questa parola" }).click();
  await page.getByRole("button", { name: /^Registra la parola/ }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await expect(page.getByRole("img", { name: /^Punteggio della parola think/ })).toBeVisible();

  await page.getByRole("button", { name: /^Registra la parola/ }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await page.getByRole("button", { name: /^Registra la parola/ }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await page.getByRole("button", { name: /^Registra la parola/ }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await expect(page.getByText(/Parola a posto: \d tentativi verdi di fila/)).toBeVisible();

  await page.getByRole("button", { name: "Torna alla frase" }).click();
  await expect(page.getByRole("button", { name: "Allena solo questa parola" })).toBeFocused();
});

test("rhythm and pauses are analysed on request", async ({ page, mock }) => {
  await mock.open(page);
  await recordSentence(page);
  expect(mock.count("GET", /\/fluency$/)).toBe(0);

  await page.getByText("Ritmo e pause", { exact: true }).click();
  await page.getByRole("button", { name: "Analizza ritmo e pause" }).click();
  await expect(page.getByText("118 parole al minuto, naturale")).toBeVisible();
  await expect(page.getByText("1, la più lunga di 0.5 s")).toBeVisible();
  await expect(page.getByText("1 (uh)")).toBeVisible();
  expect(mock.count("GET", /\/fluency$/)).toBe(1);
});

test("the rhythm analysis waits for the transcription model", async ({ page, mock }) => {
  mock.route("GET", /\/fluency$/, () => ({ status: 503, json: { detail: "asr not ready" } }));
  await mock.open(page);
  await recordSentence(page);
  await page.getByText("Ritmo e pause", { exact: true }).click();
  await page.getByRole("button", { name: "Analizza ritmo e pause" }).click();
  await expect(page.getByText(/La trascrizione si sta ancora caricando/)).toBeVisible();
});

test("a recording the engine refuses says why, in plain Italian", async ({ page, mock }) => {
  mock.route("POST", "/drill/attempts", () => ({
    status: 422,
    json: { detail: { code: "audio_too_quiet", message: "quiet" } },
  }));
  await mock.open(page);
  await page.getByRole("button", { name: "Registra", exact: true }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await expect(page.getByText("Non ti ho sentito: avvicinati al microfono e riprova.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();
});

test("hands-free: the recording stops by itself when the user stops talking", async ({ page, mock }) => {
  await mock.open(page);
  await page.getByRole("button", { name: "Registra", exact: true }).click();
  // The fake microphone goes silent after 0.6 s: no second click.
  await expect(page.getByRole("heading", { name: "Il tuo risultato" })).toBeVisible({ timeout: 15_000 });
  expect(mock.count("POST", "/drill/attempts")).toBe(1);
});

test("coaching without an API key points to the settings and scoring still works", async ({ page, mock }) => {
  mock.state.feedback = {
    status: "unavailable",
    feedback: null,
    reason: "no_api_key",
    message: "Aggiungi la chiave API Anthropic nelle impostazioni per ricevere i consigli di Claude.",
    spend_warning: false,
  };
  await mock.open(page);
  await recordSentence(page);
  await expect(page.getByText("Aggiungi la chiave API Anthropic nelle impostazioni")).toBeVisible();
  await expect(page.getByRole("region", { name: "Da sistemare per primi" })).toBeVisible();
});

test("sentences: groups, own text, deletion", async ({ page, mock }) => {
  await mock.open(page);
  await page.getByRole("button", { name: "Scegli frase" }).click();
  const picker = page.getByRole("dialog", { name: "Scegli una frase" });

  await picker.getByRole("button", { name: /H aspirata di house/ }).click();
  await picker.getByRole("button", { name: "He has a huge house on a hill." }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator("main").getByText("He has a huge house on a hill.")).toBeVisible();

  await page.getByRole("button", { name: "Scegli frase" }).click();
  await picker.getByLabel("Aggiungi un testo tuo").fill("I would like a coffee. Where is the station?");
  await picker.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator("main").getByText("I would like a coffee.")).toBeVisible();
  await expect(page.getByText("1 di 2")).toBeVisible();
  await expect(page.locator("main").getByText("Le mie frasi")).toBeVisible();

  await page.getByRole("button", { name: "Frase successiva" }).first().click();
  await expect(page.locator("main").getByText("Where is the station?")).toBeVisible();

  await page.getByRole("button", { name: "Scegli frase" }).click();
  await picker.getByRole("button", { name: "Elimina la frase: I would like a coffee." }).click();
  await expect(picker.getByText("I would like a coffee.")).toBeHidden();
  expect(mock.state.sentences.user_sentences).toHaveLength(1);
});

test("a recovery session gathers sentences for the weakest sounds", async ({ page, mock }) => {
  await mock.open(page);
  await page.getByRole("button", { name: "Scegli frase" }).click();
  await page.getByRole("button", { name: "Allena i miei punti deboli" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("main").getByText("Thank you both for thinking of them.")).toBeVisible();
  await expect(page.locator("main").getByText("Sessione di recupero")).toBeVisible();
  await expect(page.getByText("1 di 3")).toBeVisible();
  expect(mock.count("POST", "/recovery-sessions")).toBe(1);
});

test("new sentences from Claude need a key; with one they join the list and can be removed", async ({ page, mock }) => {
  await mock.open(page);
  await page.getByRole("button", { name: "Scegli frase" }).click();
  const picker = page.getByRole("dialog", { name: "Scegli una frase" });
  await picker.getByRole("button", { name: "Chiedi frasi nuove a Claude" }).click();
  await expect(picker.getByText("Serve una chiave API Anthropic: aggiungila nelle Impostazioni.")).toBeVisible();

  mock.state.hasApiKey = true;
  await picker.getByLabel("Livello").selectOption("B2");
  await picker.getByRole("button", { name: "Chiedi frasi nuove a Claude" }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator("main").getByText("Three thirsty thrushes think things through.")).toBeVisible();
  await expect(page.locator("main").getByText("Frasi scritte da Claude")).toBeVisible();
  await expect(page.locator("main").getByText("Livello B2")).toBeVisible();

  await page.getByRole("button", { name: "Scegli frase" }).click();
  await picker.getByRole("button", { name: "Elimina la frase: Three thirsty thrushes think things through." }).click();
  await expect(picker.getByText("Three thirsty thrushes think things through.")).toBeHidden();
  expect(mock.state.sentences.generated_sentences).toHaveLength(1);
});

test("the sound guide explains every sound offline and leads to its sentences", async ({ page, mock }) => {
  await mock.open(page);
  await page.getByRole("button", { name: "Guida ai suoni" }).click();
  const guide = page.getByRole("dialog", { name: "Guida ai suoni" });
  await expect(guide.getByText("TH sorda /θ/ di think")).toBeVisible();

  await guide.getByLabel("Cerca un suono").fill("house");
  await expect(guide.getByText("H aspirata /h/ di house")).toBeVisible();
  await expect(guide.getByText("TH sorda /θ/ di think")).toBeHidden();

  await guide.getByText("H aspirata /h/ di house").click();
  await expect(guide.getByText(/In italiano la H è muta: ham diventa am/)).toBeVisible();
  await guide.getByRole("button", { name: "Ascolta: hair" }).click();
  expect(mock.count("POST", "/tts")).toBe(1);

  await guide.getByRole("button", { name: "Allena questo suono con le frasi" }).click();
  await expect(guide).toBeHidden();
  await expect(page.locator("main").getByText("He has a huge house on a hill.")).toBeVisible();

  await page.getByRole("button", { name: "Guida ai suoni" }).click();
  await guide.getByLabel("Cerca un suono").fill("zzz");
  await expect(guide.getByText("Nessun suono corrisponde alla ricerca.")).toBeVisible();
});

test("accent and voice speed are saved as soon as they change", async ({ page, mock }) => {
  await mock.open(page);
  await page.getByRole("radio", { name: "Britannico" }).click();
  await expect(page.getByRole("radio", { name: "Britannico" })).toBeChecked();
  await expect.poll(() => mock.state.settings.accent).toBe("en-GB");
  await page.getByRole("radio", { name: "0.7×" }).click();
  await expect.poll(() => mock.state.settings.tts_speed).toBe(0.7);
});
