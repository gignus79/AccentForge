// Browsers: WebKit for pictures and video frames (it has the app's rounded system face natively),
// Chromium for the PDF (the only engine with page.pdf()).
import { fileUrl, loadPlaywright } from "./env.mjs";

export class Renderer {
  constructor({ shots }) {
    this.playwright = loadPlaywright();
    this.browsers = new Map();
    // What af.js needs to know about the screenshots: which exist, and their size.
    this.inventory = Object.fromEntries(
      Object.entries(shots).map(([name, s]) => [name, { w: s.pxWidth, h: s.pxHeight, nav: s.nav ?? 0 }]),
    );
  }

  async browser(engine) {
    if (!this.browsers.has(engine)) this.browsers.set(engine, this.playwright[engine].launch());
    return this.browsers.get(engine);
  }

  /** A page of the given CSS size; `scale` is the device pixel ratio of the pictures it takes. */
  async page(engine, { width, height, scale = 1 }) {
    const browser = await this.browser(engine);
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      locale: "it-IT",
      colorScheme: "light",
      reducedMotion: "no-preference",
    });
    await context.addInitScript((inventory) => {
      window.__AF_SHOTS = inventory;
    }, this.inventory);
    const page = await context.newPage();
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.problems = problems;
    return page;
  }

  /** Load a template and wait until fonts, components and screenshots are in place. */
  async open(page, file, query = {}) {
    await page.goto(fileUrl(file, query), { waitUntil: "load" });
    await page.waitForFunction(() => window.AF !== undefined, null, { timeout: 15_000 });
    await page.evaluate(() => window.AF.ready);
    if (page.problems.length) throw new Error(`${file}: ${page.problems.join(" | ")}`);
  }

  /** Which screenshots a loaded page shows, and how many of its slots had none. */
  async slots(page) {
    return page.evaluate(() => ({
      used: [...document.querySelectorAll("af-win[data-shots]")].flatMap((el) => el.dataset.shots.split(",")).filter(Boolean),
      missing:
        document.querySelectorAll(".no-shot").length +
        [...document.querySelectorAll("af-win[data-missing]")].reduce((n, el) => n + Number(el.dataset.missing), 0),
    }));
  }

  /**
   * One template → one PNG. With `selector` the picture is cut on that element (which may be
   * larger than the viewport) instead of the viewport. Returns what slots() says about the page.
   */
  async shoot({ file, query, width, height, scale = 1, out, transparent = false, engine = "webkit", selector }) {
    const page = await this.page(engine, { width, height, scale });
    try {
      await this.open(page, file, query);
      const target = selector ? page.locator(selector) : page;
      await target.screenshot({ path: out, omitBackground: transparent, animations: "disabled" });
      return await this.slots(page);
    } finally {
      await page.context().close();
    }
  }

  async close() {
    for (const browser of this.browsers.values()) await (await browser).close();
    this.browsers.clear();
  }
}
