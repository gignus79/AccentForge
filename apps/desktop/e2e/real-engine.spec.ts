// Opt-in: the real interface against the real engine. A synthetic voice (the Kokoro fixtures of
// the scorer's golden tests) plays the part of the microphone, so the whole chain runs for real:
// recording, WAV encoding, upload, scoring by the acoustic model, the result on screen.
//
//   make e2e-real          (AF_REAL_ENGINE=1 pnpm e2e real-engine)
//
// Needs the models in the Hugging Face cache (make setup + a first `make dev`). The engine writes
// only to a temporary data folder: the user's own attempts and settings are never touched, and
// nothing reaches the network (no API key is used).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { type Page, expect, test } from "@playwright/test";

const ENABLED = process.env.AF_REAL_ENGINE === "1";
const ROOT = path.resolve(process.cwd(), "../..");
const ENGINE_DIR = path.join(ROOT, "services/engine");
const AUDIO_DIR = path.join(ENGINE_DIR, "tests/fixtures/audio");

/** Fixture s01: the correct reading, and the same voice saying every TH as a T. */
const SENTENCE = "I think three things are worth thinking about.";
const CORRECT = "s01_enus_kokoro_af_heart.wav";
const WITH_ERRORS = "s01_enus_synerr_af_heart.wav";

const MODELS_TIMEOUT_MS = 300_000; // first load of the three models
const SCORE_TIMEOUT_MS = 90_000;

let engine: ChildProcess | undefined;
let dataDir: string | undefined;
let port = 0;
let token = "";

/** Runs in the page before the app: the microphone "says" the given WAV once, then is silent. */
function installVoiceMicrophone(wavBase64: string): void {
  MediaDevices.prototype.getUserMedia = async () => {
    const ctx = new AudioContext();
    const bytes = Uint8Array.from(atob(wavBase64), (c) => c.charCodeAt(0));
    const voice = ctx.createBufferSource();
    voice.buffer = await ctx.decodeAudioData(bytes.buffer);
    const out = ctx.createMediaStreamDestination();
    voice.connect(out);
    voice.start(ctx.currentTime + 0.3);
    return out.stream;
  };
}

async function openWithVoice(page: Page, wav: string, screen = ""): Promise<void> {
  await page.addInitScript(installVoiceMicrophone, readFileSync(path.join(AUDIO_DIR, wav)).toString("base64"));
  await page.goto(`/?port=${port}&token=${token}${screen ? `#/${screen}` : ""}`);
}

/** Picks the test sentence among the user's own (saved by the first test). */
async function chooseSentence(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Scegli frase" }).click();
  const picker = page.getByRole("dialog", { name: "Scegli una frase" });
  await picker.getByRole("button", { name: /^Le mie frasi/ }).click();
  await picker.getByRole("button", { name: SENTENCE, exact: true }).click();
  await expect(picker).toBeHidden();
}

/** Records the sentence hands-free (the recording stops when the voice does) and returns the score. */
async function recordAndScore(page: Page): Promise<number> {
  await expect(page.locator("main").getByText(SENTENCE)).toBeVisible();
  await page.getByRole("button", { name: "Registra", exact: true }).click();
  const ring = page.getByRole("img", { name: /^Punteggio della frase: \d+ su 100/ });
  await expect(ring).toBeVisible({ timeout: SCORE_TIMEOUT_MS });
  const label = (await ring.getAttribute("aria-label")) ?? "";
  return Number(/(\d+) su 100/.exec(label)?.[1]);
}

test.describe("real engine", () => {
  test.skip(!ENABLED, "set AF_REAL_ENGINE=1 (make e2e-real) to run against the real engine");
  test.skip(({ browserName }) => browserName !== "chromium", "one browser is enough for the real chain");
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  test.beforeAll(async () => {
    test.setTimeout(MODELS_TIMEOUT_MS + 60_000);
    expect(existsSync(path.join(AUDIO_DIR, CORRECT)), "Kokoro fixtures (make fixtures)").toBe(true);
    dataDir = mkdtempSync(path.join(os.tmpdir(), "accentforge-e2e-"));
    const env: NodeJS.ProcessEnv = { ...process.env, ACCENTFORGE_DATA_DIR: dataDir };
    delete env.VIRTUAL_ENV; // an active Anaconda env would confuse uv
    const child = spawn("uv", ["run", "engine"], { cwd: ENGINE_DIR, env, stdio: ["ignore", "pipe", "ignore"] });
    engine = child;
    await new Promise<void>((resolve, reject) => {
      let out = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        out += chunk.toString();
        const ready = /ENGINE_READY port=(\d+) token=(\S+)/.exec(out);
        if (!ready) return;
        port = Number(ready[1]);
        token = ready[2] ?? "";
        resolve();
      });
      child.once("exit", (code) => reject(new Error(`the engine stopped before it was ready (exit ${code})`)));
      child.once("error", reject);
    });
    await expect
      .poll(
        async () => {
          const res = await fetch(`http://127.0.0.1:${port}/health`, { headers: { "X-Engine-Token": token } });
          const health = (await res.json()) as { components: { name: string; status: string }[] };
          return health.components.filter((c) => c.status !== "ready").map((c) => `${c.name}: ${c.status}`);
        },
        { timeout: MODELS_TIMEOUT_MS, intervals: [2_000], message: "models still not ready" },
      )
      .toEqual([]);
  });

  test.afterAll(() => {
    engine?.kill();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });

  let correctScore = 0;

  test("a correct reading is scored well, and the model voice and the playback work", async ({ page }) => {
    await openWithVoice(page, CORRECT);
    await page.getByRole("button", { name: "Scegli frase" }).click();
    const picker = page.getByRole("dialog", { name: "Scegli una frase" });
    await picker.getByLabel("Aggiungi un testo tuo").fill(SENTENCE);
    await picker.getByRole("button", { name: "Aggiungi", exact: true }).click();
    await expect(picker).toBeHidden();

    // The model voice comes from the local TTS.
    const tts = page.waitForResponse((r) => r.url().endsWith("/tts") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Ascolta la voce modello" }).click();
    expect((await tts).status()).toBe(200);
    await page.getByRole("button", { name: "Ferma la voce modello" }).click().catch(() => undefined);

    correctScore = await recordAndScore(page);
    expect(correctScore, "score of the correct reading").toBeGreaterThanOrEqual(70);
    await expect(page.getByRole("list", { name: "Parole della frase" }).getByRole("button")).toHaveCount(8);

    // The recording just made is played back from memory, next to the model voice.
    const mine = page.getByRole("button", { name: /^Tu: / }).first();
    await mine.click();
    await expect(mine).toBeEnabled({ timeout: 15_000 }); // disabled while it plays

    // Without an API key the coaching says so, and everything else stays usable.
    await expect(page.getByText(/chiave API/i).first()).toBeVisible();
  });

  test("TH said as T is caught, word by word, with the detected sound", async ({ page }) => {
    await openWithVoice(page, WITH_ERRORS);
    await chooseSentence(page);
    const score = await recordAndScore(page);
    expect(score, "score with five TH said as T").toBeLessThan(correctScore);

    const focus = page.getByRole("region", { name: "Da sistemare per primi" });
    await expect(focus.getByRole("button").first()).toBeVisible();
    await expect(focus).toContainText("atteso /θ/, rilevato /t/");
    await expect(focus).toContainText(/TH sorda/);
    // A new session: the earlier, better attempt is remembered as the record on this sentence.
    await expect(page.getByText("Primo tentativo di questa sessione")).toBeVisible();
    await expect(page.getByText(`Il tuo record su questa frase: ${correctScore} su 100`)).toBeVisible();

    // The advice for that exact confusion comes from the offline guide.
    await focus.getByRole("button").first().click();
    await expect(page.getByText(/Hai fatto una T/).first()).toBeVisible();
  });

  test("rhythm and pauses are measured by the local transcription", async ({ page }) => {
    await openWithVoice(page, CORRECT);
    await chooseSentence(page);
    await recordAndScore(page);
    await page.getByText("Ritmo e pause", { exact: true }).click();
    await page.getByRole("button", { name: "Analizza ritmo e pause" }).click();
    await expect(page.getByText(/\d+ parole al minuto/)).toBeVisible({ timeout: SCORE_TIMEOUT_MS });
  });

  test("progress and history reflect the attempts just made", async ({ page }) => {
    await openWithVoice(page, CORRECT, "progressi");
    const history = page.getByRole("region", { name: "Cronologia" });
    await expect(history.getByText("3 di 3")).toBeVisible();
    await expect(history.getByText(SENTENCE).first()).toBeVisible();

    // A past recording is stored by the engine and can be listened to again.
    await history.getByRole("button", { name: /^Dettagli del tentativo/ }).first().click();
    const attempt = page.getByRole("dialog", { name: "Tentativo" });
    await expect(attempt.getByRole("list", { name: "Parole del tentativo" }).getByRole("button")).toHaveCount(8);
    const stored = page.waitForResponse((r) => /\/attempts\/\d+\/audio$/.test(r.url()));
    await attempt.getByRole("button", { name: "Riascoltati" }).click();
    expect((await stored).status()).toBe(200);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("slider", { name: /^Punteggio medio per giorno/ })).toBeVisible();
    // The TH is the weakest sound, with the confusion heard in the second attempt.
    const sounds = page.getByRole("region", { name: "I suoni su cui lavorare" });
    await expect(sounds.getByRole("listitem").first()).toContainText(/TH sorda/);
    await expect(sounds.getByRole("listitem").first()).toContainText("Di solito diventa /t/");
  });

  test("a conversation without an API key is refused with a clear message", async ({ page }) => {
    await openWithVoice(page, CORRECT, "conversazione");
    await expect(page.getByText("per conversare serve la tua chiave API di Anthropic")).toBeVisible();
    await page.getByRole("button", { name: /Al ristorante/ }).click();
    await expect(page.getByText(/chiave API/).nth(1)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Conversazione" })).toBeVisible();
  });
});
