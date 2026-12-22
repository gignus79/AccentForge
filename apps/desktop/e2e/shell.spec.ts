// The frame around the screens: start-up, navigation, model download and loading states.
import { FIRST_SENTENCE, expect, test } from "./fixtures/mockEngine";
import { liveRegion } from "./helpers";

test("navigation moves between the four sections and tells where the user is", async ({ page, mock }) => {
  await mock.open(page);
  const nav = page.getByRole("navigation", { name: "Sezioni" });
  await expect(nav.getByRole("link", { name: "Allenamento" })).toHaveAttribute("aria-current", "page");

  for (const title of ["Conversazione", "Progressi", "Impostazioni", "Allenamento"]) {
    await nav.getByRole("link", { name: title }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page).toHaveTitle(`${title} – AccentForge`);
    await expect(nav.getByRole("link", { name: title })).toHaveAttribute("aria-current", "page");
    // The new screen takes the focus, so reading and Tab continue from its top.
    await expect(page.locator("main")).toBeFocused();
  }

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
});

test("an unknown address falls back to the drill", async ({ page, mock }) => {
  await mock.open(page, "non-esiste");
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
});

test("the skip link is the first stop and jumps to the content", async ({ page, mock }) => {
  await mock.open(page);
  await expect(page.getByText(FIRST_SENTENCE)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Vai al contenuto" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("push to talk: holding Space records, releasing it scores", async ({ page, mock }) => {
  await mock.open(page);
  await expect(page.getByText(FIRST_SENTENCE)).toBeVisible();
  await page.keyboard.down("Space");
  await expect(page.getByRole("button", { name: "Ferma la registrazione" })).toBeVisible();
  await expect(liveRegion(page)).toContainText("Registrazione avviata");
  await page.waitForTimeout(400);
  await page.keyboard.up("Space");
  await expect(page.getByRole("heading", { name: "Il tuo risultato" })).toBeVisible();
  expect(mock.count("POST", "/drill/attempts")).toBe(1);

  // Space on a focused control keeps its usual meaning and does not record.
  await page.getByRole("radio", { name: "Americano" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Britannico" })).toBeChecked();
  await page.keyboard.press("Space");
  expect(mock.count("POST", "/drill/attempts")).toBe(1);
});

test("while the models load the user is told and cannot record yet", async ({ page, mock }) => {
  mock.state.health.components = [
    { name: "scorer", status: "loading", error: null, load_seconds: null },
    { name: "tts", status: "not_loaded", error: null, load_seconds: null },
    { name: "asr", status: "not_loaded", error: null, load_seconds: null },
  ];
  await mock.open(page);
  await expect(page.getByText("Sto caricando i modelli: tra poco puoi ascoltare e registrare.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Ascolta la voce modello" })).toBeDisabled();

  // The engine finishes loading: the screen unlocks by itself.
  mock.state.health.components = mock.state.health.components.map((c) => ({ ...c, status: "ready" as const }));
  await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled({ timeout: 10_000 });
});

test("on a new Mac the models are downloaded from inside the app, with progress", async ({ page, mock }) => {
  mock.state.health.components = [
    { name: "scorer", status: "not_downloaded", error: null, load_seconds: null },
    { name: "tts", status: "not_downloaded", error: null, load_seconds: null },
    { name: "asr", status: "ready", error: null, load_seconds: 0 },
  ];
  await mock.open(page);
  const setup = page.getByRole("region", { name: "Mancano i modelli sul tuo Mac" });
  await expect(setup.getByText("Da scaricare")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeDisabled();

  await setup.getByRole("button", { name: "Scarica i modelli" }).click();
  await expect(setup.getByRole("progressbar")).toHaveCount(2);
  await expect(setup.getByRole("progressbar").first()).toHaveAttribute("aria-valuenow", /^\d+$/);
  await expect(setup.getByText(/MB di 900 MB/).first()).toBeVisible();
  expect(mock.count("POST", "/models/download")).toBe(1);

  // Download over: the card goes away and the drill is ready.
  await expect(setup).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled({ timeout: 10_000 });
});

test("a model that failed to load can be retried", async ({ page, mock }) => {
  mock.state.health.components = [
    { name: "scorer", status: "ready", error: null, load_seconds: 0 },
    { name: "tts", status: "error", error: "boom", load_seconds: null },
    { name: "asr", status: "ready", error: null, load_seconds: 0 },
  ];
  await mock.open(page);
  await expect(page.getByText("Modello non disponibile").first()).toBeVisible();
  const setup = page.getByRole("region", { name: "Un modello non si è caricato" });
  await expect(setup.getByText("Non si è caricato", { exact: true })).toBeVisible();
  await setup.getByRole("button", { name: "Riprova" }).click();
  await expect(setup).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText("Modello non disponibile")).toHaveCount(0);
});

test("without the local engine the app explains what happened and offers to retry", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Il motore locale non è partito" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible();
});
