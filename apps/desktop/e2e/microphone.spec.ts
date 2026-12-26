// The microphone: which input records, the test in the settings, and recordings that must not
// depend on the Mac's input volume or on how noisy the room is.
import { FIRST_SENTENCE, expect, test } from "./fixtures/mockEngine";
import { liveRegion } from "./helpers";

const BUILT_IN = { deviceId: "built-in", label: "Microfono MacBook Pro" };
const USB = { deviceId: "usb-1", label: "Scarlett 2i2 USB" };
const STORAGE_KEY = "accentforge.microphone";
/** A voice and a room as a Mac with the input volume turned down delivers them. */
const LOW_INPUT = { voice: 0.004, room: 0.0002 };

const record = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Registra", exact: true }).click();
const result = (page: import("@playwright/test").Page) => page.getByRole("heading", { name: "Il tuo risultato" });

test.describe("input volume and room noise", () => {
  test("a low input volume: the recording still stops by itself and reaches the engine at a normal level", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 900, ...LOW_INPUT });
    await mock.open(page);
    await record(page);
    // No second click: the end of the voice is heard against the room, not against a fixed level.
    await expect(result(page)).toBeVisible({ timeout: 12_000 });
    const uploads = await mock.uploads(page);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.peak).toBeGreaterThan(0.5); // the microphone itself peaked at 0.004
    expect(uploads[0]?.seconds).toBeLessThan(6);
  });

  test("a noisy room is not taken for a voice that never stops", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 900, voice: 0.3, room: 0.03 });
    await mock.open(page);
    await record(page);
    await expect(result(page)).toBeVisible({ timeout: 12_000 });
    const uploads = await mock.uploads(page);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.seconds).toBeLessThan(6);
  });

  test("a recording at a normal level is not made louder than it was", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 900, voice: 0.9 });
    await mock.open(page);
    await record(page);
    await expect(result(page)).toBeVisible({ timeout: 12_000 });
    const peak = (await mock.uploads(page))[0]?.peak ?? 0;
    expect(peak).toBeGreaterThan(0.6);
    expect(peak).toBeLessThanOrEqual(1);
  });

  test("when nobody speaks nothing is sent, and the message names the microphone", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 0, voice: 0, room: 0.001 });
    await mock.open(page);
    await expect(page.getByText(FIRST_SENTENCE)).toBeVisible();
    await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();
    await page.keyboard.down("Space");
    await expect(page.getByRole("button", { name: "Ferma la registrazione" })).toBeVisible();
    await page.waitForTimeout(1_000);
    await page.keyboard.up("Space");
    await expect(
      page.getByText("Non ti ho sentito: parla più vicino al microfono «Microfono MacBook Pro».", { exact: false }),
    ).toBeVisible();
    expect(mock.count("POST", "/drill/attempts")).toBe(0);
    expect(await mock.uploads(page)).toEqual([]);
    await expect(page.getByRole("button", { name: "Registra", exact: true })).toBeEnabled();
  });

  test("an input that sends no signal ends the recording and says which one it is", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 0, voice: 0, room: 0 });
    await mock.open(page);
    await record(page);
    await expect(
      page.getByText("Dal microfono «Microfono MacBook Pro» non arriva alcun segnale.", { exact: false }),
    ).toBeVisible({ timeout: 8_000 });
    expect(mock.count("POST", "/drill/attempts")).toBe(0);
  });
});

test.describe("choice of the input", () => {
  test("the settings list the connected inputs; the chosen one records, and the choice is kept", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 600, devices: [BUILT_IN, USB] });
    await mock.open(page, "impostazioni");
    const input = page.getByLabel("Ingresso audio");
    await expect(input).toHaveValue("");
    await expect(input.getByRole("option")).toHaveText(["Predefinito di sistema", BUILT_IN.label, USB.label]);

    await input.selectOption({ label: USB.label });
    await expect(liveRegion(page)).toHaveText(`Microfono: ${USB.label}.`);
    // Saved at once: the form of the other settings has nothing to save.
    await expect(page.getByRole("button", { name: "Salva le impostazioni" })).toBeDisabled();

    await page.getByRole("link", { name: "Allenamento" }).click();
    await record(page);
    await expect(result(page)).toBeVisible({ timeout: 12_000 });
    expect(await mock.microphoneRequests(page)).toEqual([USB.deviceId]);

    await page.reload();
    await page.getByRole("link", { name: "Impostazioni" }).click();
    await expect(page.getByLabel("Ingresso audio")).toHaveValue(USB.deviceId);
    await page.getByRole("link", { name: "AccentForge, vai alla Home" }).click();
    await expect(page.getByRole("region", { name: "Tutto pronto?" })).toContainText(USB.label);

    await page.getByRole("link", { name: "Impostazioni" }).click();
    await page.getByLabel("Ingresso audio").selectOption({ label: "Predefinito di sistema" });
    await expect(liveRegion(page)).toHaveText("Microfono: quello predefinito di sistema.");
    expect(await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY)).toBeNull();
  });

  test("a chosen input that is unplugged: the default one records, and the app says so", async ({ page, mock }) => {
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [STORAGE_KEY, JSON.stringify(USB)] as const,
    );
    await mock.open(page);
    await record(page);
    await expect(
      page.getByText(`Il microfono scelto («${USB.label}») non è collegato: uso quello predefinito.`),
    ).toBeVisible();
    await expect(result(page)).toBeVisible({ timeout: 12_000 });
    expect(await mock.microphoneRequests(page)).toEqual([null]);

    await page.getByRole("link", { name: "Impostazioni" }).click();
    const input = page.getByLabel("Ingresso audio");
    await expect(input).toHaveValue(USB.deviceId);
    await expect(input.getByRole("option", { name: `${USB.label} (non collegato)` })).toBeDisabled();
    await expect(page.getByText(`«${USB.label}» non è collegato`)).toBeVisible();
  });

  test("an input whose id changed is found again by its name", async ({ page, mock }) => {
    await page.addInitScript(
      ([key, value]) => {
        if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value);
      },
      [STORAGE_KEY, JSON.stringify({ deviceId: "old-id", label: USB.label })] as const,
    );
    await mock.useMicrophone(page, { speechMs: 600, devices: [BUILT_IN, USB] });
    await mock.open(page);
    await record(page);
    await expect(result(page)).toBeVisible({ timeout: 12_000 });
    expect((await mock.microphoneRequests(page)).at(-1)).toBe(USB.deviceId);
    expect(await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY)).toBe(JSON.stringify(USB));
  });
});

test.describe("microphone test in the settings", () => {
  test("a voice at a normal level: heard, with the name of the input and a replay", async ({ page, mock }) => {
    await mock.open(page, "impostazioni");
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    await expect(page.getByText("Di' una frase qualsiasi")).toBeVisible();
    await expect(page.getByRole("button", { name: "Ferma la prova" })).toBeVisible();
    // It ends by itself after the voice.
    await expect(page.getByText(`Ti sento bene. Microfono in uso: ${BUILT_IN.label}.`)).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole("button", { name: "Riascolta la prova" })).toBeEnabled();
    expect(mock.count("POST", "/drill/attempts")).toBe(0); // the test never leaves the window
  });

  test("a weak signal still works, and the app suggests raising the input volume", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 900, ...LOW_INPUT });
    await mock.open(page, "impostazioni");
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    await expect(page.getByText("Ti sento, ma il segnale è debole")).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText("Impostazioni di Sistema › Suono › Ingresso")).toBeVisible();
  });

  test("an input without signal is reported", async ({ page, mock }) => {
    await mock.useMicrophone(page, { speechMs: 0, voice: 0, room: 0 });
    await mock.open(page, "impostazioni");
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    await expect(page.getByText("non arriva alcun segnale", { exact: false })).toBeVisible({ timeout: 8_000 });
  });

  test("without the permission the app says where to give it", async ({ page, mock }) => {
    await page.addInitScript(() => {
      MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
      MediaDevices.prototype.enumerateDevices = () => Promise.resolve([]);
    });
    await mock.open(page, "impostazioni");
    await expect(page.getByText("macOS mostra i nomi dei microfoni solo dopo")).toBeVisible();
    await page.getByRole("button", { name: "Mostra i microfoni collegati" }).click();
    await expect(page.getByText("Non ho il permesso di usare il microfono")).toBeVisible();
    await page.getByRole("button", { name: "Prova il microfono" }).click();
    await expect(page.getByText("Microfono non disponibile", { exact: false })).toBeVisible();
  });
});
