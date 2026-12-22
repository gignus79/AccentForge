// Conversation practice: a partner played by Claude, every turn scored and corrected.
import { expect, test } from "./fixtures/mockEngine";
import { HEARD, OPENING_LINES, PARTNER_REPLIES } from "./fixtures/mockData";
import { liveRegion } from "./helpers";

test.beforeEach(({ mock }) => {
  mock.state.hasApiKey = true;
});

test("without an API key the screen says what is missing and where to add it", async ({ page, mock }) => {
  mock.state.hasApiKey = false;
  await mock.open(page, "conversazione");
  await expect(page.getByRole("heading", { level: 1, name: "Conversazione" })).toBeVisible();
  await expect(page.getByText("per conversare serve la tua chiave API di Anthropic")).toBeVisible();

  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await expect(page.getByText("Serve una chiave API Anthropic: aggiungila nelle Impostazioni.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Conversazione" })).toBeVisible();

  await page.getByRole("link", { name: "Aggiungila nelle Impostazioni" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
});

test("a typed turn gets a reply and Claude's corrections", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByRole("button", { name: /Al ristorante/ }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Al ristorante" })).toBeVisible();
  const transcript = page.getByRole("list", { name: "Conversazione" });
  await expect(transcript.getByText(OPENING_LINES.restaurant ?? "")).toBeVisible();
  await expect(transcript.getByText("Jamie, al servizio in sala")).toBeVisible();
  await expect(page.getByText("Tocca a te.")).toBeVisible();
  // The partner opens aloud, in the model voice.
  await expect.poll(() => mock.count("POST", "/tts")).toBe(1);

  await page.getByLabel("Scrivi la tua risposta in inglese").fill("I will take the fish.");
  await page.getByRole("button", { name: "Invia" }).click();

  await expect(transcript.getByText("I will take the fish.")).toBeVisible();
  await expect(transcript.getByText(PARTNER_REPLIES[0])).toBeVisible();
  await expect(transcript.getByText("scritto")).toBeVisible();
  await expect(transcript.getByText("1 correzione")).toBeVisible();
  await expect(page.getByLabel("Scrivi la tua risposta in inglese")).toHaveValue("");
  expect(mock.socketMessages).toEqual([JSON.stringify({ type: "text", text: "I will take the fish." })]);

  await transcript.getByRole("button", { name: /^Dettagli del turno/ }).click();
  const detail = page.getByRole("dialog", { name: "Il tuo turno" });
  await expect(detail.getByText("Calco dall'italiano")).toBeVisible();
  await expect(detail.getByText("I'll have", { exact: true })).toBeVisible();
  await expect(detail.getByText("Detto in modo più naturale")).toBeVisible();
  await expect(detail.getByText("Hai scritto questo turno: la pronuncia si valuta solo quando parli.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(detail).toBeHidden();
});

test("a spoken turn is transcribed, scored word by word and announced", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await expect(page.getByText("Tocca a te.")).toBeVisible();

  await page.getByRole("button", { name: "Parla" }).click();
  await expect(page.getByRole("timer", { name: "Durata della registrazione" })).toBeVisible();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();

  const transcript = page.getByRole("list", { name: "Conversazione" });
  await expect(transcript.getByText(/pronuncia \d+ su 100/)).toBeVisible();
  await expect(transcript.getByText(PARTNER_REPLIES[0])).toBeVisible();
  await expect(liveRegion(page)).toContainText(/Il tuo turno: pronuncia \d+ su 100, 1 correzione\./);
  expect(mock.socketMessages).toEqual(["<audio>"]);
  // The weak words are marked in the transcript, with a label for screen readers.
  await expect(transcript.getByText("(da rivedere)").first()).toBeAttached();

  await transcript.getByRole("button", { name: /^Dettagli del turno/ }).click();
  const detail = page.getByRole("dialog", { name: "Il tuo turno" });
  await expect(detail.getByText(HEARD)).toBeVisible();
  await expect(detail.getByRole("img", { name: /^Pronuncia del turno/ })).toBeVisible();
  await expect(detail.getByRole("list", { name: "Parole del turno" }).getByRole("button")).toHaveCount(10);
  await expect(detail.getByText(/Hai fatto una T: la lingua ha chiuso il passaggio dell'aria/).first()).toBeVisible();
  await expect(detail.getByText("Il consiglio di Claude")).toBeVisible();
  await expect(detail.getByText("118 parole al minuto, naturale")).toBeVisible();

  await detail.getByRole("button", { name: "Riascoltati" }).click();
  await expect.poll(() => mock.count("GET", /^\/attempts\/\d+\/audio$/)).toBe(1);
});

test("the conversation ends with a wrap-up and a practice session on its weak sounds", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await page.getByLabel("Scrivi la tua risposta in inglese").fill("A table for two, please.");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByText("Tocca a te.")).toBeVisible();

  await page.getByRole("button", { name: "Termina e vedi il riepilogo" }).click();
  await expect(page.getByRole("heading", { name: "Com'è andata" })).toBeVisible();
  await expect(page.getByText("Ordina con “I'll have”")).toBeVisible();
  await expect(page.getByText("media 41 su 100, in 4 parole")).toBeVisible();
  await expect(page.getByRole("heading", { name: "La conversazione, turno per turno" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Conversazione" }).getByText("A table for two, please.")).toBeVisible();

  await page.getByRole("button", { name: "Allena questi suoni" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page.locator("main").getByText("Sessione di recupero")).toBeVisible();
  await expect(page.locator("main").getByText("Thank you both for thinking of them.")).toBeVisible();
});

test("past conversations can be reviewed, and an open one resumed", async ({ page, mock }) => {
  mock.seedHistory();
  await mock.open(page, "conversazione");

  const past = page.getByRole("region", { name: "Le tue conversazioni" });
  await past.getByRole("button", { name: /^Rivedi: Al ristorante/ }).click();
  await expect(page.getByRole("heading", { name: "Com'è andata" })).toBeVisible();
  await expect(page.getByText("Yes, a table for two please.")).toBeVisible();
  await expect(page.getByText("nessuna correzione")).toBeVisible();

  await page.getByRole("button", { name: "Tutte le conversazioni" }).click();
  await page.getByRole("button", { name: /Quattro chiacchiere/ }).click();
  await page.getByLabel("Scrivi la tua risposta in inglese").fill("I know her from work.");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByText("Tocca a te.")).toBeVisible();

  // Leaving without ending keeps the conversation open.
  await page.getByRole("button", { name: "Tutte le conversazioni" }).click();
  await expect(past.getByText("in corso")).toBeVisible();
  await past.getByRole("button", { name: /^Riprendi: Quattro chiacchiere/ }).click();
  await expect(page.getByRole("list", { name: "Conversazione" }).getByText("I know her from work.")).toBeVisible();
  await expect(page.getByText("Tocca a te.")).toBeVisible();
  // A resumed conversation does not replay its opening line.
  expect(mock.count("POST", "/tts")).toBe(1);
});

test("a scenario of the user's own starts a conversation too", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByLabel("Di cosa vuoi parlare?").fill("Devo presentare il mio progetto a un cliente americano.");
  await page.getByRole("button", { name: "Inizia questa conversazione" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Scenario libero" })).toBeVisible();
  await expect(page.getByText("Il tuo interlocutore").first()).toBeVisible();
  expect(mock.state.conversations.at(-1)?.custom_prompt).toBe("Devo presentare il mio progetto a un cliente americano.");
});

test("a turn the engine refuses, or cannot correct, says so and the conversation goes on", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await expect(page.getByText("Tocca a te.")).toBeVisible();

  mock.state.partner.turnError = {
    type: "error",
    scope: "turn",
    code: "no_speech",
    message: "Non ho sentito parole: riprova parlando più vicino al microfono.",
  };
  await page.getByRole("button", { name: "Parla" }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await expect(page.getByText("Non ho sentito parole: riprova parlando più vicino al microfono.")).toBeVisible();
  await expect(page.getByText("Tocca a te.")).toBeVisible();

  mock.state.partner.turnError = null;
  mock.state.partner.analysisUnavailable = { reason: "rate_limited", message: "Claude è occupato: riprova tra poco." };
  await page.getByLabel("Scrivi la tua risposta in inglese").fill("A table for two.");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByText("Non ho sentito parole")).toBeHidden();
  const transcript = page.getByRole("list", { name: "Conversazione" });
  await expect(transcript.getByText(PARTNER_REPLIES[0])).toBeVisible();
  await transcript.getByRole("button", { name: /^Dettagli del turno/ }).click();
  await expect(page.getByRole("dialog").getByText("Claude è occupato: riprova tra poco.")).toBeVisible();
});

test("the partner's voice can be switched off", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await page.getByRole("button", { name: "Togli la voce del partner" }).click();
  await expect(page.getByRole("button", { name: "Riattiva la voce del partner" })).toHaveAttribute("aria-pressed", "true");
  // Replaying a line is still possible on request.
  await page.getByRole("button", { name: "Riascolta questa battuta" }).click();
  await expect.poll(() => mock.count("POST", "/tts")).toBe(2);
});

test("a dropped connection is reopened; when the engine is gone the user can retry", async ({ page, mock }) => {
  await mock.open(page, "conversazione");
  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await expect(page.getByText("Tocca a te.")).toBeVisible();

  await mock.dropSockets();
  await expect(page.getByText("Mi collego al motore locale…")).toBeVisible();
  await expect(page.getByText("Tocca a te.")).toBeVisible({ timeout: 10_000 });

  mock.socketsRefused = true;
  await mock.dropSockets();
  await expect(page.getByText("Connessione persa.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Parla" })).toBeHidden();

  mock.socketsRefused = false;
  await page.getByRole("button", { name: "Riconnetti" }).click();
  await expect(page.getByText("Tocca a te.")).toBeVisible({ timeout: 10_000 });
  await page.getByLabel("Scrivi la tua risposta in inglese").fill("Still here.");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByRole("list", { name: "Conversazione" }).getByText("Still here.")).toBeVisible();
});

test("while the transcription model loads the user can already write", async ({ page, mock }) => {
  mock.state.health.components = [
    { name: "scorer", status: "ready", error: null, load_seconds: 0 },
    { name: "tts", status: "ready", error: null, load_seconds: 0 },
    { name: "asr", status: "loading", error: null, load_seconds: null },
  ];
  await mock.open(page, "conversazione");
  await expect(page.getByText("Il riconoscimento vocale si sta ancora caricando: puoi già iniziare")).toBeVisible();
  await page.getByRole("button", { name: /Al ristorante/ }).click();
  await expect(page.getByRole("button", { name: "Parla" })).toBeDisabled();
  await page.getByLabel("Scrivi la tua risposta in inglese").fill("Yes, please.");
  await page.getByRole("button", { name: "Invia" }).click();
  await expect(page.getByRole("list", { name: "Conversazione" }).getByText(PARTNER_REPLIES[0])).toBeVisible();
});
