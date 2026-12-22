// Settings: practice preferences, the Anthropic key, the recordings kept on the Mac, the theme.
import { expect, test } from "./fixtures/mockEngine";
import { liveRegion, recordSentence } from "./helpers";

test("preferences are saved only when something changed, and can be undone", async ({ page, mock }) => {
  await mock.open(page, "impostazioni");
  const save = page.getByRole("button", { name: "Salva le impostazioni" });
  await expect(save).toBeDisabled();

  await page.getByLabel("Accento").selectOption("en-GB");
  await expect(save).toBeEnabled();
  await page.getByRole("button", { name: "Annulla le modifiche" }).click();
  await expect(save).toBeDisabled();
  await expect(page.getByLabel("Accento")).toHaveValue("en-US");

  await page.getByLabel("Accento").selectOption("en-GB");
  await page.getByLabel("Limite di spesa mensile (USD)").fill("12.5");
  await save.click();
  await expect(liveRegion(page)).toHaveText("Impostazioni salvate.");
  expect(mock.state.settings).toMatchObject({ accent: "en-GB", monthly_spend_limit_usd: 12.5 });
  await expect(save).toBeDisabled();

  // The drill follows the saved accent.
  await page.getByRole("link", { name: "Allenamento" }).click();
  await expect(page.getByRole("radio", { name: "Britannico" })).toBeChecked();
});

test("a value the engine refuses is reported and nothing is lost", async ({ page, mock }) => {
  mock.route("PUT", "/settings", () => ({
    status: 422,
    json: { detail: [{ loc: ["body", "tts_speed"], msg: "out of range", type: "value_error" }] },
  }));
  await mock.open(page, "impostazioni");
  await page.getByLabel("Accento").selectOption("en-GB");
  await page.getByRole("button", { name: "Salva le impostazioni" }).click();
  await expect(page.getByText(/Un valore non è valido: controlla i campi e riprova\./)).toBeVisible();
  await expect(page.getByLabel("Accento")).toHaveValue("en-GB");
  await expect(page.getByRole("button", { name: "Salva le impostazioni" })).toBeEnabled();
});

test("the Anthropic key is checked, saved, verified and removed without ever being shown", async ({ page, mock }) => {
  await mock.open(page, "impostazioni");
  const card = page.getByRole("region", { name: "Chiave API Anthropic" });
  await expect(card.getByText("Nessuna chiave salvata")).toBeVisible();
  await expect(card.getByRole("button", { name: "Verifica" })).toBeDisabled();

  const field = card.getByLabel("Chiave API");
  await expect(field).toHaveAttribute("type", "password");
  await field.fill("not-a-key");
  await card.getByRole("button", { name: "Salva la chiave" }).click();
  await expect(card.getByText("Non sembra una chiave API Anthropic (inizia con sk-ant-).")).toBeVisible();

  await field.fill("sk-ant-test-0000");
  await card.getByRole("button", { name: "Salva la chiave" }).click();
  await expect(card.getByText("Chiave valida: Claude è raggiungibile.")).toBeVisible();
  await expect(card.getByText("Chiave salvata", { exact: true })).toBeVisible();
  // The field is emptied: the key is never echoed back.
  await expect(card.getByLabel("Sostituisci la chiave salvata")).toHaveValue("");
  await expect(page.locator("body")).not.toContainText("sk-ant-test-0000");

  mock.state.apiKeyTest = { ok: false, reason: "auth_error", message: "La chiave API non è valida." };
  await card.getByRole("button", { name: "Verifica" }).click();
  await expect(card.getByText("La chiave API non è valida.")).toBeVisible();

  await card.getByRole("button", { name: "Rimuovi" }).click();
  await expect(card.getByText("Nessuna chiave salvata")).toBeVisible();
  expect(mock.state.hasApiKey).toBe(false);
});

test("this month's spending is shown against the limit", async ({ page, mock }) => {
  mock.state.usage = { month_usd: 4.3, limit_usd: 5, warning: true, blocked: false };
  await mock.open(page, "impostazioni");
  await expect(page.getByText("Spesa di questo mese (stimata)")).toBeVisible();
  await expect(page.getByText("oltre l'80%")).toBeVisible();
});

test("all recordings can be deleted, after a confirmation", async ({ page, mock }) => {
  await mock.open(page);
  await recordSentence(page);
  await page.getByRole("link", { name: "Impostazioni" }).click();

  const card = page.getByRole("region", { name: "Le tue registrazioni" });
  await expect(card.getByText(/La tua voce resta su questo Mac/)).toBeVisible();
  await card.getByRole("button", { name: "Elimina tutte le registrazioni" }).click();
  await expect(card.getByText("Elimino tutte le registrazioni? Non si possono recuperare.")).toBeVisible();

  // Changing one's mind deletes nothing.
  await card.getByRole("button", { name: "Annulla" }).click();
  expect(mock.count("DELETE", "/recordings")).toBe(0);

  await card.getByRole("button", { name: "Elimina tutte le registrazioni" }).click();
  await card.getByRole("button", { name: "Sì, elimina tutto" }).click();
  await expect(card.getByText("1 registrazione eliminata.")).toBeVisible();
  expect(mock.history.every((a) => !a.has_audio)).toBe(true);

  await card.getByRole("button", { name: "Elimina tutte le registrazioni" }).click();
  await card.getByRole("button", { name: "Sì, elimina tutto" }).click();
  await expect(card.getByText("Non c'erano registrazioni da eliminare.")).toBeVisible();
});

test("the theme follows the system, or the user's choice, across reloads", async ({ page, mock }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await mock.open(page, "impostazioni");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("radio", { name: "Chiaro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.getByRole("radio", { name: "Come il sistema" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("settings the engine cannot return can be loaded again", async ({ page, mock }) => {
  let broken = true;
  mock.route("GET", "/settings", () => (broken ? { status: 500, json: { detail: "boom" } } : undefined));
  await mock.open(page, "impostazioni");
  await expect(page.getByText("Non riesco a leggere le impostazioni dal motore locale.")).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByLabel("Accento")).toBeVisible();
});
