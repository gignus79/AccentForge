// Opt-in: takes the reference screenshots of the main screens, light and dark, at three widths.
//
//   AF_SHOTS_DIR=/some/folder pnpm e2e screenshots
//
// Without AF_SHOTS_DIR every test here is skipped, so the normal run stays fast.
import path from "node:path";
import process from "node:process";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures/mockEngine";

const DIR = process.env.AF_SHOTS_DIR;
const WIDTHS = [390, 820, 1280] as const;
const THEMES = ["light", "dark"] as const;
const HEIGHT = 844;

/** A screenshot of the whole screen: the window grows to fit what <main> scrolls. */
async function shot(page: Page, name: string): Promise<void> {
  if (!DIR) return;
  const width = page.viewportSize()?.width ?? WIDTHS[0];
  const needed = await page.evaluate(() => {
    const main = document.querySelector("main");
    return main ? main.scrollHeight + (window.innerHeight - main.clientHeight) : window.innerHeight;
  });
  await page.setViewportSize({ width, height: Math.max(HEIGHT, needed) });
  await page.evaluate(() => document.querySelector("main")?.scrollTo({ top: 0 }));
  await page.screenshot({ path: path.join(DIR, `${name}.png`), animations: "disabled" });
  await page.setViewportSize({ width, height: HEIGHT });
}

test.describe("screenshots", () => {
  test.skip(!DIR, "set AF_SHOTS_DIR=<folder> to take the screenshots");
  test.skip(({ browserName }) => browserName !== "chromium", "one set of screenshots is enough");

  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      test(`${theme} ${width}`, async ({ page, mock }) => {
        const tag = `${theme}-${width}`;
        await page.setViewportSize({ width, height: HEIGHT });
        await page.emulateMedia({ colorScheme: theme });

        mock.state.hasApiKey = true;
        mock.freeConversations = true;
        mock.seedHistory();

        await mock.open(page, "home");
        await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
        await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
        await expect(page.getByRole("region", { name: "Ultimi tentativi" }).getByRole("listitem").first()).toBeVisible();
        await shot(page, `home-${tag}`);

        await page.getByRole("navigation", { name: "Sezioni" }).getByRole("link", { name: "Allenamento" }).click();
        await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
        await shot(page, `drill-idle-${tag}`);

        await page.getByRole("button", { name: "Registra", exact: true }).click();
        await expect(page.getByRole("button", { name: "Ferma la registrazione" })).toBeVisible();
        if (DIR) await page.screenshot({ path: path.join(DIR, `drill-recording-${tag}.png`), animations: "disabled" });
        await page.getByRole("button", { name: "Ferma la registrazione" }).click();
        await expect(page.getByRole("heading", { name: "Il tuo risultato" })).toBeVisible();
        await expect(page.getByText("Al prossimo tentativo")).toBeVisible();
        await shot(page, `drill-result-${tag}`);

        await page.getByRole("button", { name: "Allena solo questa parola" }).click();
        await page.getByRole("button", { name: /^Registra la parola/ }).click();
        await page.getByRole("button", { name: "Ferma la registrazione" }).click();
        await expect(page.getByText("Riascoltati")).toBeVisible();
        await shot(page, `drill-word-${tag}`);

        await page.getByRole("button", { name: "Torna alla frase" }).click();
        await page.getByRole("button", { name: "Scegli frase" }).click();
        await expect(page.getByRole("dialog", { name: "Scegli una frase" })).toBeVisible();
        if (DIR) await page.screenshot({ path: path.join(DIR, `drill-picker-${tag}.png`), animations: "disabled" });
        await page.keyboard.press("Escape");

        await page.getByRole("link", { name: "Impostazioni" }).click();
        await expect(page.getByRole("heading", { level: 1, name: "Impostazioni" })).toBeVisible();
        await expect(page.getByLabel("Accento")).toBeVisible();
        await shot(page, `settings-${tag}`);

        await page.getByRole("link", { name: "Progressi" }).click();
        await expect(page.getByRole("heading", { level: 1, name: "Progressi" })).toBeVisible();
        await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
        await expect(page.getByRole("region", { name: "Cronologia" }).getByRole("listitem").first()).toBeVisible();
        await shot(page, `progress-${tag}`);

        await page.getByRole("link", { name: "Conversazione" }).click();
        await expect(page.getByRole("button", { name: /Al ristorante/ }).first()).toBeVisible();
        await shot(page, `conversation-home-${tag}`);

        await page.getByRole("button", { name: /Al ristorante/ }).first().click();
        await expect(page.getByText("Tocca a te.")).toBeVisible();
        await page.getByRole("button", { name: "Parla" }).click();
        await page.getByRole("button", { name: "Ferma la registrazione" }).click();
        const talk = page.getByRole("list", { name: "Conversazione" });
        await expect(talk.getByText("1 correzione")).toBeVisible();
        await expect(page.getByText("Tocca a te.")).toBeVisible();
        await shot(page, `conversation-${tag}`);

        await talk.getByRole("button", { name: /^Dettagli del turno/ }).click();
        await expect(page.getByRole("dialog", { name: "Il tuo turno" }).getByText("Detto in modo più naturale")).toBeVisible();
        if (DIR) await page.screenshot({ path: path.join(DIR, `conversation-turn-${tag}.png`), animations: "disabled" });
        await page.keyboard.press("Escape");

        await page.getByRole("button", { name: "Termina e vedi il riepilogo" }).click();
        await expect(page.getByRole("heading", { name: "Com'è andata" })).toBeVisible();
        await shot(page, `conversation-summary-${tag}`);
      });
    }
  }
});
