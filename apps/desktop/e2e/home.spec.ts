// The home: where the app opens and the logo leads, plus the reminder of a missing API key.
import { expect, test } from "./fixtures/mockEngine";

const HOME_LINK = "AccentForge, vai alla Home";
const REMINDER = "Chiave API mancante";

test("the app opens on the home, and the logo leads back to it from any screen", async ({ page, mock }) => {
  await mock.open(page, "");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page).toHaveTitle("Home – AccentForge");
  await expect(page.getByRole("link", { name: HOME_LINK })).toHaveAttribute("aria-current", "page");

  await page.getByRole("region", { name: "Riprendi" }).getByRole("link", { name: /l'allenamento$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page.getByRole("link", { name: HOME_LINK })).not.toHaveAttribute("aria-current", "page");

  await page.getByRole("link", { name: HOME_LINK }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.locator("main")).toBeFocused();
});

test("an unknown address falls back to the home", async ({ page, mock }) => {
  await mock.open(page, "non-esiste");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
});

test("on a narrow window the home has no tab: the logo in the header is the way back", async ({ page, mock }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mock.open(page, "progressi");
  const nav = page.getByRole("navigation", { name: "Sezioni" });
  await expect(nav.getByRole("link")).toHaveCount(4);
  await page.getByRole("link", { name: HOME_LINK }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
});

test("a new user finds an invitation to start, not empty charts", async ({ page, mock }) => {
  mock.withoutPractice();
  await mock.open(page, "home");
  await expect(page.getByRole("link", { name: "Inizia l'allenamento" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Inizia dalla prima frase" })).toBeVisible();
  await expect(page.getByText("Dopo i primi tentativi vedrai qui")).toBeVisible();
  await expect(page.getByText("Registra qualche frase: ti dirò")).toBeVisible();
  await expect(page.getByText("Ancora nessun tentativo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Allenali ora" })).toHaveCount(0);

  await page.getByRole("link", { name: "Fai conversazione" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Conversazione" })).toBeVisible();
});

test("the home sums up the practice and starts a session on the weakest sounds", async ({ page, mock }) => {
  mock.state.hasApiKey = true;
  mock.seedHistory();
  await mock.open(page, "home");

  await expect(page.getByRole("link", { name: "Continua l'allenamento" })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Punteggio medio negli ultimi 30 giorni/ })).toBeVisible();
  await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
  const sounds = page.getByRole("region", { name: "Suoni da rifinire" });
  await expect(sounds.getByRole("listitem").first()).toBeVisible();
  expect(await sounds.getByRole("listitem").count()).toBeLessThanOrEqual(3);
  const recent = page.getByRole("region", { name: "Ultimi tentativi" });
  await expect(recent.getByRole("listitem")).toHaveCount(4);
  // The figures come from the same analytics as the progress screen.
  expect(mock.last("GET", "/analytics/weaknesses")?.query).toContain("days=30");

  await sounds.getByRole("button", { name: "Allenali ora" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page.getByText("Sessione di recupero").first()).toBeVisible();
});

test("the home tells what is set up: the key, the microphone, the models", async ({ page, mock }) => {
  await mock.open(page, "home");
  const ready = page.getByRole("region", { name: "Tutto pronto?" });
  const row = (name: string) => ready.getByRole("listitem").filter({ hasText: name });
  await expect(row("Claude")).toContainText("Da fare");
  await expect(row("Claude")).toContainText("Manca la chiave API");
  await expect(row("Microfono")).toContainText("Ingresso predefinito del Mac");
  await expect(row("Modelli sul Mac")).toContainText("Pronti");

  await row("Claude").getByRole("link", { name: "Gestisci la chiave" }).click();
  await page.getByLabel("Chiave API", { exact: true }).fill("sk-ant-test-key");
  await page.getByRole("button", { name: "Salva la chiave" }).click();
  await expect(page.getByText("Chiave valida: Claude è raggiungibile.")).toBeVisible();

  await page.getByRole("link", { name: HOME_LINK }).click();
  await expect(row("Claude")).toContainText("A posto");
  await expect(row("Claude")).toContainText("Chiave salvata");
});

test("when the engine cannot report the progress the home says so and retries", async ({ page, mock }) => {
  let down = true;
  mock.route("GET", "/analytics/weaknesses", () => (down ? { status: 500, json: { detail: "boom" } } : undefined));
  await mock.open(page, "home");
  await expect(page.getByText("Non riesco a leggere i tuoi progressi dal motore locale.")).toBeVisible();
  // What does not depend on the figures is still there.
  await expect(page.getByRole("link", { name: "Inizia l'allenamento" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Fai conversazione" })).toBeVisible();
  down = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByRole("region", { name: "Tutto pronto?" })).toBeVisible();
});

test.describe("reminder of the missing API key", () => {
  test("it is shown where nothing else explains it, and leads to the settings", async ({ page, mock }) => {
    await mock.open(page, "home");
    const reminder = page.getByRole("status", { name: REMINDER });
    await expect(reminder).toContainText("Manca la chiave API di Claude.");
    await expect(reminder).toContainText("Punteggi e colori funzionano lo stesso");

    for (const [section, shown] of [["Allenamento", true], ["Progressi", true], ["Conversazione", false]] as const) {
      await page.getByRole("navigation", { name: "Sezioni" }).getByRole("link", { name: section }).click();
      await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
      await expect(reminder).toHaveCount(shown ? 1 : 0);
    }

    await page.getByRole("navigation", { name: "Sezioni" }).getByRole("link", { name: "Allenamento" }).click();
    await reminder.getByRole("link", { name: "Aggiungi la chiave" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
    await expect(reminder).toHaveCount(0);
  });

  test("it goes away once the key is saved, and comes back when the key is removed", async ({ page, mock }) => {
    await mock.open(page, "impostazioni");
    await page.getByLabel("Chiave API", { exact: true }).fill("sk-ant-test-key");
    await page.getByRole("button", { name: "Salva la chiave" }).click();
    await expect(page.getByText("Chiave valida: Claude è raggiungibile.")).toBeVisible();
    await page.getByRole("link", { name: "Allenamento" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
    await expect(page.getByRole("status", { name: REMINDER })).toHaveCount(0);

    await page.getByRole("link", { name: "Impostazioni" }).click();
    await page.getByRole("button", { name: "Rimuovi" }).click();
    await expect(page.getByText("Nessuna chiave salvata")).toBeVisible();
    await page.getByRole("link", { name: "Allenamento" }).click();
    await expect(page.getByRole("status", { name: REMINDER })).toBeVisible();
  });

  test("it can be put away, and stays away on the other screens", async ({ page, mock }) => {
    await mock.open(page);
    const reminder = page.getByRole("status", { name: REMINDER });
    await reminder.getByRole("button", { name: "Nascondi" }).click();
    await expect(reminder).toHaveCount(0);
    await page.getByRole("link", { name: "Progressi" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Progressi" })).toBeVisible();
    await expect(reminder).toHaveCount(0);
  });

  test("with a key saved it never shows", async ({ page, mock }) => {
    mock.state.hasApiKey = true;
    await mock.open(page, "home");
    await expect(page.getByRole("region", { name: "Tutto pronto?" })).toBeVisible();
    await expect(page.getByRole("status", { name: REMINDER })).toHaveCount(0);
  });
});
