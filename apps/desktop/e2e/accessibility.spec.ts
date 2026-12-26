// Accessibility and responsiveness, checked on every screen and state the user can reach:
// automated WCAG rules (axe), keyboard-only use, focus handling, target sizes, reduced motion,
// reflow at narrow widths. The screens are driven the way a user would, against the mock engine.
import type { Page } from "@playwright/test";
import { type MockEngine, expect, test } from "./fixtures/mockEngine";
import { expectNoA11yViolations, expectNoHorizontalOverflow, recordSentence } from "./helpers";

/** WCAG 2.2 AA (2.5.8): pointer targets are at least 24 by 24 CSS pixels. */
const MIN_TARGET_PX = 24;
/** Phone, tablet and desktop window widths, plus the 320 px reflow width of WCAG 1.4.10. */
const WIDTHS = [320, 390, 820, 1280] as const;

type Step = (page: Page, mock: MockEngine) => Promise<void>;

/** Every state worth checking, each reached from a fresh page. */
const STATES: readonly (readonly [string, Step])[] = [
  ["home, nothing yet", async (page, mock) => {
    mock.withoutPractice();
    await mock.open(page, "home");
    await expect(page.getByRole("heading", { name: "Inizia dalla prima frase" })).toBeVisible();
    await expect(page.getByRole("status", { name: "Chiave API mancante" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Tutto pronto?" })).toContainText("Da fare");
  }],
  ["home, with a history", async (page, mock) => {
    mock.state.hasApiKey = true;
    mock.seedHistory();
    await mock.open(page, "home");
    await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Ultimi tentativi" }).getByRole("listitem").first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Tutto pronto?" })).toContainText("A posto");
  }],
  ["drill, ready to record", async (page, mock) => {
    await mock.open(page);
    await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();
  }],
  ["drill, recording", async (page, mock) => {
    await mock.open(page);
    await page.getByRole("button", { name: "Registra", exact: true }).click();
    await expect(page.getByRole("button", { name: "Ferma la registrazione" })).toBeVisible();
  }],
  ["drill, result with coaching", async (page, mock) => {
    await mock.open(page);
    await recordSentence(page);
    await expect(page.getByText("Al prossimo tentativo")).toBeVisible();
    await page.getByText("Esercizi per questo suono").first().click();
    await page.getByText("Ritmo e pause", { exact: true }).click();
    await page.getByRole("button", { name: "Analizza ritmo e pause" }).click();
    await expect(page.getByText("118 parole al minuto, naturale")).toBeVisible();
  }],
  ["drill, one word on its own", async (page, mock) => {
    await mock.open(page);
    await recordSentence(page);
    await page.getByRole("button", { name: "Allena solo questa parola" }).click();
    await page.getByRole("button", { name: /^Registra la parola/ }).click();
    await page.getByRole("button", { name: "Ferma la registrazione" }).click();
    await expect(page.getByRole("img", { name: /^Punteggio della parola/ })).toBeVisible();
  }],
  ["drill, attempt refused", async (page, mock) => {
    mock.route("POST", "/drill/attempts", () => ({ status: 422, json: { detail: { code: "audio_too_quiet", message: "quiet" } } }));
    await mock.open(page);
    await page.getByRole("button", { name: "Registra", exact: true }).click();
    await page.getByRole("button", { name: "Ferma la registrazione" }).click();
    await expect(page.getByText(/Non ti ho sentito/)).toBeVisible();
  }],
  ["drill, nobody spoke", async (page, mock) => {
    await mock.useMicrophone(page, { speechMs: 0, voice: 0, room: 0.001 });
    await mock.open(page);
    await page.getByRole("button", { name: "Registra", exact: true }).click();
    await page.waitForTimeout(700);
    await page.getByRole("button", { name: "Ferma la registrazione" }).click();
    await expect(page.getByText(/Non ti ho sentito: parla più vicino al microfono/)).toBeVisible();
  }],
  ["sentence picker", async (page, mock) => {
    mock.state.hasApiKey = true;
    await mock.open(page);
    await page.getByRole("button", { name: "Scegli frase" }).click();
    await expect(page.getByRole("dialog", { name: "Scegli una frase" })).toBeVisible();
  }],
  ["sound guide", async (page, mock) => {
    await mock.open(page);
    await page.getByRole("button", { name: "Guida ai suoni" }).click();
    await page.getByRole("dialog", { name: "Guida ai suoni" }).getByText("TH sorda /θ/ di think").click();
    await expect(page.getByText("L'errore tipico di chi parla italiano").first()).toBeVisible();
  }],
  ["models to download", async (page, mock) => {
    mock.state.health.components = [
      { name: "scorer", status: "not_downloaded", error: null, load_seconds: null },
      { name: "tts", status: "not_downloaded", error: null, load_seconds: null },
      { name: "asr", status: "not_downloaded", error: null, load_seconds: null },
    ];
    mock.state.download = { totalBytes: 900_000_000, stepBytes: 1_000_000 };
    await mock.open(page);
    await page.getByRole("button", { name: "Scarica i modelli" }).click();
    await expect(page.getByRole("progressbar").first()).toBeVisible();
  }],
  ["conversation, choosing a scenario", async (page, mock) => {
    mock.state.hasApiKey = true;
    mock.seedHistory();
    await mock.open(page, "conversazione");
    await expect(page.getByRole("button", { name: /Al ristorante/ }).first()).toBeVisible();
  }],
  ["conversation, without a key", async (page, mock) => {
    await mock.open(page, "conversazione");
    await expect(page.getByText("per conversare serve la tua chiave API di Anthropic")).toBeVisible();
  }],
  ["conversation, live with a scored turn", async (page, mock) => {
    mock.state.hasApiKey = true;
    await mock.open(page, "conversazione");
    await page.getByRole("button", { name: /Al ristorante/ }).click();
    await expect(page.getByText("Tocca a te.")).toBeVisible();
    await page.getByRole("button", { name: "Parla" }).click();
    await page.getByRole("button", { name: "Ferma la registrazione" }).click();
    await expect(page.getByRole("list", { name: "Conversazione" }).getByText("1 correzione")).toBeVisible();
    await expect(page.getByText("Tocca a te.")).toBeVisible();
  }],
  ["conversation, a turn in detail", async (page, mock) => {
    mock.state.hasApiKey = true;
    await mock.open(page, "conversazione");
    await page.getByRole("button", { name: /Al ristorante/ }).click();
    await expect(page.getByText("Tocca a te.")).toBeVisible();
    await page.getByRole("button", { name: "Parla" }).click();
    await page.getByRole("button", { name: "Ferma la registrazione" }).click();
    await page.getByRole("button", { name: /^Dettagli del turno/ }).click();
    await expect(page.getByRole("dialog", { name: "Il tuo turno" }).getByText("Detto in modo più naturale")).toBeVisible();
  }],
  ["conversation, wrap-up", async (page, mock) => {
    mock.state.hasApiKey = true;
    mock.seedHistory();
    await mock.open(page, "conversazione");
    await page.getByRole("button", { name: /^Rivedi: Al ristorante/ }).click();
    await expect(page.getByRole("heading", { name: "Com'è andata" })).toBeVisible();
  }],
  ["progress", async (page, mock) => {
    mock.seedHistory();
    await mock.open(page, "progressi");
    await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
    await expect(page.getByText("4 di 4")).toBeVisible();
    await page.getByText("Calco dall'italiano").click();
    await page.getByRole("region", { name: "Andamento del punteggio" }).getByText("Mostra i dati in tabella").click();
  }],
  ["progress, a past attempt", async (page, mock) => {
    mock.seedHistory();
    await mock.open(page, "progressi");
    await page.getByRole("button", { name: /^Dettagli del tentativo/ }).first().click();
    await expect(page.getByRole("dialog", { name: "Tentativo" }).getByRole("list", { name: "Parole del tentativo" })).toBeVisible();
  }],
  ["progress, nothing yet", async (page, mock) => {
    mock.withoutPractice();
    await mock.open(page, "progressi");
    await expect(page.getByRole("heading", { name: /^Nessun tentativo/ })).toBeVisible();
  }],
  ["settings", async (page, mock) => {
    await mock.open(page, "impostazioni");
    await expect(page.getByLabel("Accento")).toBeVisible();
    await page.getByRole("button", { name: "Elimina tutte le registrazioni" }).click();
  }],
  ["settings, microphone chosen and tested", async (page, mock) => {
    await mock.useMicrophone(page, {
      speechMs: 600,
      devices: [
        { deviceId: "built-in", label: "Microfono MacBook Pro" },
        { deviceId: "usb-1", label: "Scarlett 2i2 USB" },
      ],
    });
    await mock.open(page, "impostazioni");
    await page.getByLabel("Ingresso audio").selectOption({ label: "Scarlett 2i2 USB" });
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    await expect(page.getByText(/^Ti sento bene\./)).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole("button", { name: "Riascolta la prova" })).toBeVisible();
  }],
  ["settings, microphone test running", async (page, mock) => {
    await mock.useMicrophone(page, { speechMs: 20_000 });
    await mock.open(page, "impostazioni");
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    const stop = page.getByRole("button", { name: "Ferma la prova" });
    await expect(stop).toBeVisible();
    await expect(page.getByText("Di' una frase qualsiasi")).toBeVisible();
    // The button turns from white to red: judge its colours once the change is over.
    await stop.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  }],
  ["settings, weak microphone", async (page, mock) => {
    await mock.useMicrophone(page, { speechMs: 900, voice: 0.004, room: 0.0002 });
    await mock.open(page, "impostazioni");
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    await expect(page.getByText(/^Ti sento, ma il segnale è debole/)).toBeVisible({ timeout: 12_000 });
  }],
  ["engine not running", async (page) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Il motore locale non è partito" })).toBeVisible();
  }],
];

for (const theme of ["light", "dark"] as const) {
  test.describe(`WCAG rules, ${theme} theme`, () => {
    test.use({ colorScheme: theme });
    for (const [name, reach] of STATES) {
      test(`${name}`, async ({ page, mock }) => {
        await reach(page, mock);
        await expectNoA11yViolations(page, `${name} (${theme})`);
      });
    }
  });
}

test.describe("responsive layout", () => {
  for (const width of WIDTHS) {
    for (const [name, reach] of STATES) {
      test(`${name} fits a ${width}px window`, async ({ page, mock }) => {
        await page.setViewportSize({ width, height: 800 });
        await reach(page, mock);
        await expectNoHorizontalOverflow(page, `${name} at ${width}px`);
      });
    }
  }

  test("the navigation is a bottom bar on a phone and a side rail on wider windows", async ({ page, mock }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await mock.open(page);
    const nav = page.getByRole("navigation", { name: "Sezioni" });
    const phone = await nav.boundingBox();
    expect(phone && phone.y > 600 && phone.width > 380).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    const desktop = await nav.boundingBox();
    expect(desktop && desktop.x === 0 && desktop.height > 700).toBe(true);
  });
});

test.describe("pointer targets", () => {
  for (const [name, reach] of STATES) {
    test(`${name}: every control is at least ${MIN_TARGET_PX}px`, async ({ page, mock }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await reach(page, mock);
      const small = await page.evaluate((min) => {
        const controls = document.querySelectorAll<HTMLElement>(
          "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=radio], [role=slider]",
        );
        return [...controls]
          .filter((el) => {
            const style = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            // Not targets: hidden controls, the skip link (off screen until focused) and links
            // inside a sentence, which WCAG 2.5.8 exempts ("inline" exception).
            const inline = el.tagName === "A" && style.display === "inline";
            return style.visibility !== "hidden" && box.width > 0 && box.height > 0 && !el.classList.contains("skip-link") && !inline;
          })
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.width < min || box.height < min;
          })
          .map((el) => {
            const box = el.getBoundingClientRect();
            return `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}" ${Math.round(box.width)}×${Math.round(box.height)}`;
          });
      }, MIN_TARGET_PX);
      expect(small, `${name}: controls smaller than ${MIN_TARGET_PX}px`).toEqual([]);
    });
  }
});

test.describe("keyboard only", () => {
  test("a whole correction round without the mouse", async ({ page, mock }) => {
    await mock.open(page);
    await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();

    // Record and stop with Enter on the microphone button.
    await page.getByRole("button", { name: "Registra", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Ferma la registrazione" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Il tuo risultato" })).toBeVisible();

    // Pick another word with the keyboard.
    const them = page.getByRole("list", { name: "Parole della frase" }).getByRole("button", { name: /^them/ });
    await them.focus();
    await page.keyboard.press("Enter");
    await expect(them).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { level: 3, name: "them" })).toBeVisible();

    // Practise it alone and come back: the focus returns where it was.
    await page.getByRole("button", { name: "Allena solo questa parola" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /^Registra la parola/ }).focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("Space");
    await expect(page.getByRole("img", { name: /^Punteggio della parola them/ })).toBeVisible();
    await page.getByRole("button", { name: "Torna alla frase" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Allena solo questa parola" })).toBeFocused();
    expect(mock.count("POST", "/drill/attempts")).toBe(2);
  });

  test("every control of the drill can be reached with Tab, in reading order", async ({ page, mock }) => {
    await mock.open(page);
    await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();
    const reached: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const name = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return "";
        return (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
      });
      if (name === reached[0]) break; // back to the first stop
      reached.push(name);
    }
    expect(reached[0]).toBe("Vai al contenuto");
    for (const expected of ["AccentForge, vai alla Home", "Home", "Allenamento", "Conversazione", "Progressi", "Impostazioni", "Aggiungi la chiave", "Scegli frase", "Guida ai suoni", "Ascolta la voce modello", "Registra"]) {
      expect(reached, `Tab reaches “${expected}”`).toContain(expected);
    }
    expect(reached.indexOf("Ascolta la voce modello")).toBeLessThan(reached.indexOf("Registra"));
  });

  test("a dialog keeps the focus inside, closes with Escape and gives the focus back", async ({ page, mock }) => {
    await mock.open(page);
    const opener = page.getByRole("button", { name: "Scegli frase" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Scegli una frase" });
    await expect(dialog).toBeVisible();
    // A native modal dialog: Tab goes through its controls and the browser's own bar (where the
    // document has no focused element), never to the page behind it.
    const where = () =>
      dialog.evaluate((el) => (el.contains(document.activeElement) ? "dialog" : document.activeElement === document.body ? "browser" : "page"));
    const stops = new Set<string>();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      stops.add(await where());
    }
    await page.keyboard.press("Shift+Tab");
    stops.add(await where());
    expect([...stops]).not.toContain("page");
    expect([...stops]).toContain("dialog");
    // The page behind cannot be clicked either: the dialog's backdrop is on top of it.
    expect(await page.evaluate(() => document.elementFromPoint(4, 4)?.closest("dialog") !== null)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("the logo opens the home from the keyboard", async ({ page, mock }) => {
    await mock.open(page, "progressi");
    await expect(page.getByRole("heading", { level: 1, name: "Progressi" })).toBeVisible();
    await page.getByRole("link", { name: "AccentForge, vai alla Home" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    await expect(page.locator("main")).toBeFocused();
  });

  test("the microphone is chosen and tried without the mouse", async ({ page, mock }) => {
    await mock.useMicrophone(page, {
      speechMs: 600,
      devices: [
        { deviceId: "built-in", label: "Microfono MacBook Pro" },
        { deviceId: "usb-1", label: "Scarlett 2i2 USB" },
      ],
    });
    await mock.open(page, "impostazioni");
    const input = page.getByLabel("Ingresso audio");
    await input.focus();
    await input.selectOption("usb-1");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Prova il microfono" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Ti sento bene. Microfono in uso: Scarlett 2i2 USB.")).toBeVisible({ timeout: 12_000 });
    // The button that started the test is still where the focus is.
    await expect(page.getByRole("button", { name: "Prova il microfono" })).toBeFocused();
  });

  test("radio groups move with the arrow keys", async ({ page, mock }) => {
    await mock.open(page, "progressi");
    await page.getByRole("radio", { name: "30 giorni" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "90 giorni" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "90 giorni" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("radio", { name: "7 giorni" })).toBeChecked();
  });

  test("a conversation turn can be typed and sent from the keyboard", async ({ page, mock }) => {
    mock.state.hasApiKey = true;
    await mock.open(page, "conversazione");
    await page.getByRole("button", { name: /Al ristorante/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Tocca a te.")).toBeVisible();
    await page.getByLabel("Scrivi la tua risposta in inglese").focus();
    // Space in the text field types a space: it does not start a recording.
    await page.keyboard.type("A table for two, please.");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("list", { name: "Conversazione" }).getByText("A table for two, please.")).toBeVisible();
    expect(mock.socketMessages).toEqual([JSON.stringify({ type: "text", text: "A table for two, please." })]);
  });

  test("the focused control always shows a visible outline", async ({ page, mock }) => {
    await mock.open(page);
    await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const outline = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return null;
        const style = getComputedStyle(el);
        return { label: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30), style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
      });
      expect(outline?.style, `outline on “${outline?.label}”`).not.toBe("none");
      expect(outline?.width, `outline width on “${outline?.label}”`).toBeGreaterThanOrEqual(2);
    }
  });
});

test.describe("perception", () => {
  test("score states are never told by colour alone", async ({ page, mock }) => {
    await mock.open(page);
    await recordSentence(page);
    // Every word says its state in text for screen readers, and the legend spells the three states.
    const words = page.getByRole("list", { name: "Parole della frase" }).getByRole("button");
    for (const word of await words.all()) {
      await expect(word).toHaveAccessibleName(/(bene|quasi|da rivedere)/);
    }
    const legend = page.getByRole("list", { name: "Legenda" });
    await expect(legend.getByText("bene")).toBeVisible();
    await expect(legend.getByText("quasi")).toBeVisible();
    await expect(legend.getByText("da rivedere")).toBeVisible();
  });

  test("English text is marked as English inside the Italian interface", async ({ page, mock }) => {
    await mock.open(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    await expect(page.locator("main [lang=en]").first()).toContainText("I think three of them are coming on Thursday.");
  });

  test("results and errors are announced to screen readers", async ({ page, mock }) => {
    await mock.open(page);
    await page.getByRole("button", { name: "Registra", exact: true }).click();
    await expect(page.getByTestId("live-region")).toContainText("Registrazione avviata");
    await page.getByRole("button", { name: "Ferma la registrazione" }).click();
    await expect(page.getByTestId("live-region")).toContainText(/Punteggio \d+ su 100/);
    await expect(page.getByTestId("live-region")).toHaveAttribute("aria-live", /polite|assertive/);
  });

  test("with reduced motion nothing animates", async ({ page, mock }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mock.open(page);
    await page.getByRole("button", { name: "Registra", exact: true }).click();
    await expect(page.getByRole("button", { name: "Ferma la registrazione" })).toBeVisible();
    const moving = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("*")]
        .filter((el) => {
          const style = getComputedStyle(el);
          const seconds = (value: string) => Math.max(...value.split(",").map((part) => parseFloat(part) * (part.trim().endsWith("ms") ? 0.001 : 1)));
          const animated = style.animationName !== "none" && seconds(style.animationDuration) > 0.001;
          return animated || seconds(style.transitionDuration) > 0.001;
        })
        .map((el) => el.className.toString().slice(0, 60)),
    );
    expect(moving).toEqual([]);
  });

  test("the page can be zoomed to 200% without losing content", async ({ page, mock }) => {
    // 200% zoom of a 1280px window is a 640px layout viewport.
    await page.setViewportSize({ width: 640, height: 400 });
    await mock.open(page);
    await recordSentence(page);
    await expectNoHorizontalOverflow(page, "result at 200% zoom");
    await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible();
  });
});
