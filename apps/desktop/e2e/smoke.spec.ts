import AxeBuilder from "@axe-core/playwright";
import { FIRST_SENTENCE, expect, test } from "./fixtures/mockEngine";

test("the drill screen loads against the mock engine with no accessibility violations", async ({
  page,
  mock,
}) => {
  await mock.open(page);

  await expect(page.getByRole("heading", { level: 1, name: "Allenamento" })).toBeVisible();
  await expect(page).toHaveTitle("Allenamento – AccentForge");
  await expect(page.getByText(FIRST_SENTENCE)).toBeVisible();
  await expect(page.getByRole("button", { name: "Registra" })).toBeEnabled();

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
});
