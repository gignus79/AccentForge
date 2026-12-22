// Progress: where the user stands, which sounds to work on, and every past attempt.
import { FIRST_SENTENCE, expect, test } from "./fixtures/mockEngine";

test("the overview shows the score, the practice habit and the trend", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  await expect(page.getByRole("heading", { level: 1, name: "Progressi" })).toBeVisible();

  const stats = page.locator("dl").first();
  await expect(stats.getByText("Punteggio medio")).toBeVisible();
  await expect(stats.getByText("66", { exact: true })).toBeVisible();
  await expect(stats.getByText("su 100 · migliore 93")).toBeVisible();
  await expect(stats.getByText("negli ultimi 30")).toBeVisible();
  await expect(stats.getByText("giorni di fila")).toBeVisible();

  await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
  await expect(page.getByRole("slider", { name: /^Parole al minuto, per giorno/ })).toBeVisible();
  await expect(page.getByRole("slider", { name: /^Pause per tentativo, per giorno/ })).toBeVisible();
  await expect(page.getByRole("slider", { name: /^Riempitivi per tentativo, per giorno/ })).toBeVisible();

  // The weakest sound comes first, with what it usually turns into.
  const sounds = page.getByRole("region", { name: "I suoni su cui lavorare" }).getByRole("listitem");
  await expect(sounds.first()).toContainText("TH sorda /θ/ di think");
  await expect(sounds.first()).toContainText("media 41 su 100");
  await expect(sounds.first()).toContainText("sbagliato 21 volte su 46");
  await expect(sounds.first()).toContainText("in crescita di 14 punti");
  await expect(sounds.first()).toContainText("Di solito diventa /t/ (15 volte)");

  await expect(page.getByRole("heading", { name: "Suoni in più" })).toBeVisible();

  // Recurring grammar corrections, by kind.
  await page.getByText("Calco dall'italiano").click();
  await expect(page.getByText("Al ristorante si ordina con “I'll have”.")).toBeVisible();
});

test("the period changes every figure and keeps the page in place while loading", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  await expect(page.getByText("negli ultimi 30")).toBeVisible();
  await page.getByRole("radio", { name: "7 giorni" }).click();
  await expect(page.getByText("negli ultimi 7")).toBeVisible();
  expect(mock.last("GET", "/analytics/weaknesses")?.query).toBe("?days=7");
  await page.getByRole("radio", { name: "90 giorni" }).click();
  await expect(page.getByText("negli ultimi 90")).toBeVisible();
});

test("the trend chart can be read with the keyboard and as a table", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  const chart = page.getByRole("slider", { name: /^Punteggio medio per giorno/ });
  const days = mock.state.weaknesses(30).score_trend;

  await chart.focus();
  await expect(chart).toHaveAttribute("aria-valuenow", String(days.length));
  await expect(chart).toHaveAttribute("aria-valuetext", /^\d{1,2} \S+: \d+ su 100, \d+ tentativ[oi]$/);

  await page.keyboard.press("Home");
  await expect(chart).toHaveAttribute("aria-valuenow", "1");
  await expect(chart).toHaveAttribute("aria-valuetext", new RegExp(`: ${days[0]?.mean_score} su 100, ${days[0]?.attempts} tentativ`));
  await page.keyboard.press("ArrowRight");
  await expect(chart).toHaveAttribute("aria-valuenow", "2");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuenow", "1");
  await page.keyboard.press("End");
  await expect(chart).toHaveAttribute("aria-valuenow", String(days.length));

  // The same numbers, as a real table.
  const card = page.getByRole("region", { name: "Andamento del punteggio" });
  await card.getByText("Mostra i dati in tabella").click();
  await expect(card.getByRole("table")).toBeVisible();
  await expect(card.getByRole("row")).toHaveCount(days.length + 1);
  await expect(card.getByRole("columnheader", { name: "Punteggio medio" })).toBeVisible();
});

test("pointing at the chart shows the value of that day", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  const chart = page.getByRole("slider", { name: /^Punteggio medio per giorno/ });
  const box = await chart.boundingBox();
  if (!box) throw new Error("chart not laid out");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(chart.getByTestId("chart-tooltip")).toBeVisible();
  await expect(chart.getByTestId("chart-tooltip")).toContainText("su 100");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 200);
  await expect(chart.getByTestId("chart-tooltip")).toBeHidden();
});

test("a weak sound leads straight to sentences that train it", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  await page.getByRole("button", { name: "Allena: TH sorda /θ/ di think" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page.locator("main").getByText("Thank you both for thinking of them.")).toBeVisible();
  expect(mock.last("POST", "/recovery-sessions")?.json).toMatchObject({ phonemes: ["θ"] });
});

test("the weakest sounds together make a recovery session", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  await page.getByRole("button", { name: "Allena i miei punti deboli" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page.locator("main").getByText("Sessione di recupero")).toBeVisible();
  expect(mock.last("POST", "/recovery-sessions")?.json).not.toHaveProperty("phonemes");
});

test("each sound opens its pronunciation guide", async ({ page, mock }) => {
  await mock.open(page, "progressi");
  await page.getByRole("button", { name: "Come si pronuncia: TH sorda /θ/ di think" }).click();
  const guide = page.getByRole("dialog", { name: "TH sorda /θ/ di think" });
  await expect(guide.getByText("Come si fa")).toBeVisible();
  await expect(guide.getByText("L'errore tipico di chi parla italiano")).toBeVisible();
  await guide.getByRole("button", { name: "Ascolta: think" }).first().click();
  expect(mock.count("POST", "/tts")).toBe(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Come si pronuncia: TH sorda /θ/ di think" })).toBeFocused();
});

test("the history lists every attempt and reopens any of them", async ({ page, mock }) => {
  mock.seedHistory();
  await mock.open(page, "progressi");
  const history = page.getByRole("region", { name: "Cronologia" });
  await expect(history.getByRole("listitem")).toHaveCount(4);
  await expect(history.getByText("4 di 4")).toBeVisible();

  await history.getByRole("button", { name: "Conversazione" }).click();
  await expect(history.getByText("Nessun tentativo di questo tipo.")).toBeVisible();
  await history.getByRole("button", { name: "Allenamento" }).click();
  await expect(history.getByRole("listitem")).toHaveCount(4);

  // The newest attempt, in full.
  await history.getByRole("button", { name: /^Dettagli del tentativo/ }).first().click();
  const attempt = page.getByRole("dialog", { name: "Tentativo" });
  await expect(attempt.getByRole("img", { name: /^Punteggio del tentativo/ })).toBeVisible();
  await expect(attempt.getByRole("list", { name: "Parole del tentativo" }).getByRole("button")).toHaveCount(9);
  await attempt.getByRole("button", { name: "Riascoltati" }).click();
  await expect.poll(() => mock.count("GET", /^\/attempts\/\d+\/audio$/)).toBe(1);

  await attempt.getByRole("button", { name: "Riprova questa frase" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page.locator("main").getByText(FIRST_SENTENCE)).toBeVisible();
});

test("an attempt scored by an older engine stays in the history, clearly marked", async ({ page, mock }) => {
  mock.seedHistory();
  await mock.open(page, "progressi");
  const history = page.getByRole("region", { name: "Cronologia" });
  await history.getByRole("button", { name: /^Dettagli del tentativo/ }).last().click();
  const attempt = page.getByRole("dialog", { name: "Tentativo" });
  await expect(attempt.getByText(/Valutato con una versione precedente del motore \(0\.1\.0\)/)).toBeVisible();
  await expect(attempt.getByText("La registrazione è stata eliminata; il punteggio resta.")).toBeVisible();
  await expect(attempt.getByRole("button", { name: "Riascoltati" })).toBeHidden();
});

test("a long history loads a page at a time", async ({ page, mock }) => {
  mock.seedHistory().seedAttempts(25);
  await mock.open(page, "progressi");
  const history = page.getByRole("region", { name: "Cronologia" });
  await expect(history.getByText("20 di 29")).toBeVisible();
  await history.getByRole("button", { name: "Mostra altri" }).click();
  await expect(history.getByText("29 di 29")).toBeVisible();
  await expect(history.getByRole("button", { name: "Mostra altri" })).toBeHidden();
  await expect(history.getByRole("listitem")).toHaveCount(29);
});

test("with no attempts yet the screen says how to start", async ({ page, mock }) => {
  const filled = mock.state.weaknesses;
  mock.state.weaknesses = (days) => {
    const w = filled(days);
    return {
      ...w,
      overview: { ...w.overview, attempts: 0, drill_attempts: 0, conversation_turns: 0, practice_days: 0, streak_days: 0, mean_score: null, best_score: null },
      sounds: [],
      insertions: [],
      score_trend: [],
      fluency_trend: [],
      grammar: [],
    };
  };
  await mock.open(page, "progressi");
  await expect(page.getByRole("heading", { name: "Nessun tentativo negli ultimi 30 giorni" })).toBeVisible();
  await expect(page.getByText("Ancora nessun tentativo.")).toBeVisible();
  await page.getByRole("link", { name: "Vai all'allenamento" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
});

test("when the analytics cannot be loaded the screen says so", async ({ page, mock }) => {
  mock.route("GET", "/analytics/weaknesses", () => ({ status: 500, json: { detail: "boom" } }));
  await mock.open(page, "progressi");
  await expect(page.getByText("Non riesco a caricare i tuoi progressi dal motore locale.")).toBeVisible();
});
