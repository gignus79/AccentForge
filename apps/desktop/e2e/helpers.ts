// Shared checks of the end-to-end suites.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures/mockEngine";

/** Fails with the list of accessibility violations axe finds on the page as it is now. */
export async function expectNoA11yViolations(page: Page, label: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${label} · ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

/** Records one hands-on attempt in the drill: press the microphone, then stop. */
export async function recordSentence(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Registra", exact: true }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await expect(page.getByRole("heading", { name: "Il tuo risultato" })).toBeVisible();
}

/** The page never scrolls sideways: nothing is wider than the window. */
export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    const main = document.querySelector("main");
    return {
      page: doc.scrollWidth - doc.clientWidth,
      main: main ? main.scrollWidth - main.clientWidth : 0,
    };
  });
  expect(overflow, `${label}: horizontal overflow in CSS pixels`).toEqual({ page: 0, main: 0 });
}

/** The live region screen readers listen to (src/components/status.tsx). */
export function liveRegion(page: Page) {
  return page.getByTestId("live-region");
}

/** Tries the same sentence again and waits until that attempt, the `nth` of the test, is scored. */
export async function retrySentence(page: Page, mock: { count: (m: string, p: string) => number }, nth: number): Promise<void> {
  await page.getByRole("button", { name: "Riprova" }).click();
  await page.getByRole("button", { name: "Ferma la registrazione" }).click();
  await expect.poll(() => mock.count("POST", "/drill/attempts")).toBe(nth);
  await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Il tuo risultato" })).toBeVisible();
}
