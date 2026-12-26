// A fake AccentForge engine for browser tests. page.route() answers every engine endpoint with
// canned data typed with the generated contracts, so the real UI runs without Python, models or
// a microphone. Usage:
//
//   import { expect, test } from "./fixtures/mockEngine";
//   test("…", async ({ page, mock }) => {
//     mock.state.settings.accent = "en-GB";                 // change canned data before opening
//     mock.route("GET", "/usage", () => ({ status: 500 })); // or replace one endpoint
//     await mock.open(page, "impostazioni");
//   });
import { Buffer } from "node:buffer";
import type {
  Accent,
  ApiKeyTestResult,
  AttemptDetail,
  AttemptListItem,
  AttemptListResponse,
  ConversationClientMessage,
  ConversationDetail,
  ConversationEvent,
  ConversationEventOf,
  ConversationListItem,
  ConversationStart,
  ConversationSummary,
  ConversationTurnAnalysis,
  DownloadProgress,
  DrillAttemptResponse,
  DrillFeedbackResponse,
  FluencyResponse,
  GenerateResponse,
  GuideResponse,
  HealthResponse,
  ModelsStatusResponse,
  PhonemeScore,
  RecoverySession,
  ScenarioInfo,
  SentenceScore,
  SentencesResponse,
  SettingsResponse,
  SpendStatus,
  Unavailable,
  UserSentence,
  UserSettings,
  UserSettingsUpdate,
  WeaknessesResponse,
  WordScore,
} from "@accentforge/contracts";
import {
  type Page,
  type Request,
  type Route,
  type WebSocketRoute,
  test as base,
  expect,
} from "@playwright/test";
import {
  CUSTOM_OPENING,
  HEARD,
  OPENING_LINES,
  PARTNER_REPLIES,
  defaultAnalysis,
  defaultGuide,
  defaultRecovery,
  defaultScenarios,
  defaultSummary,
  defaultWeaknesses,
  fluencyMetrics,
  focusFor,
  seededConversation,
} from "./mockData";

export const MOCK_PORT = 48_151;
export const MOCK_TOKEN = "mock-engine-token";
const TOKEN_HEADER = "x-engine-token"; // src/config.ts ENGINE.tokenHeader, lower-cased by the browser

/* ------------------------------------------------------------------ canned data */

/** The first curated sentence: what the drill shows when the app opens. */
export const FIRST_SENTENCE = "I think three of them are coming on Thursday.";

export function defaultSentences(): SentencesResponse {
  return {
    groups: [
      {
        id: "th",
        label_it: "TH: /θ/ di think e /ð/ di this",
        target_phonemes: ["θ", "ð"],
        sentences: [
          { text: FIRST_SENTENCE, level: "A2" },
          { text: "Thank you for the birthday present, it was lovely.", level: "A2" },
          { text: "They met their mother and brother at the station.", level: "A2" },
          { text: "Both of those paths go through the north side.", level: "B1" },
        ],
      },
      {
        id: "ih_ee",
        label_it: "Vocale corta /ɪ/ di ship contro lunga /iː/ di sheep",
        target_phonemes: ["ɪ", "iː"],
        sentences: [
          { text: "Please sit in this seat and wait a bit.", level: "A2" },
          { text: "He will leave the ship at three.", level: "A2" },
        ],
      },
      {
        id: "h",
        label_it: "H aspirata di house",
        target_phonemes: ["h"],
        sentences: [{ text: "He has a huge house on a hill.", level: "A2" }],
      },
    ],
    user_sentences: [],
    generated_sentences: [],
  };
}

export function defaultSettings(): UserSettings {
  return {
    accent: "en-US",
    coach_model: "claude-sonnet-5-5",
    fast_model: "claude-haiku-5-5",
    explanation_language: "it",
    tts_speed: 1,
    tts_voice: { "en-US": "af_heart", "en-GB": "bf_emma" },
    recording_retention_days: 30,
    monthly_spend_limit_usd: 5,
    microphone_device_id: null,
  };
}

export function defaultHealth(): HealthResponse {
  return {
    status: "ok",
    engine_version: "0.0.0-mock",
    scorer_version: "mock",
    components: [
      { name: "scorer", status: "ready", error: null, load_seconds: 0 },
      { name: "tts", status: "ready", error: null, load_seconds: 0 },
      { name: "asr", status: "ready", error: null, load_seconds: 0 },
    ],
  };
}

export function defaultFeedback(): DrillFeedbackResponse {
  return {
    status: "ok",
    reason: null,
    message: null,
    spend_warning: false,
    feedback: {
      summary_it:
        "Ritmo e vocali vanno bene. Il suono da sistemare è il TH: in “think” e “them” la lingua resta dietro i denti e ne esce una T o una D.",
      top_issues: [
        {
          word: "think",
          expected_ipa: "θ",
          detected_ipa: "t",
          tip_it: "Appoggia la punta della lingua tra i denti e soffia senza voce: l'aria passa, non si ferma.",
        },
        {
          word: "them",
          expected_ipa: "ð",
          detected_ipa: "d",
          tip_it: "Stessa posizione di “think”, ma con la voce: senti vibrare la lingua tra i denti.",
        },
      ],
      next_attempt_tip_it: "Rallenta su “think” e “them” e tieni la lingua tra i denti un attimo più a lungo.",
    },
  };
}

/** IPA of the words in FIRST_SENTENCE; other words fall back to their letters. */
const LEXICON: Record<string, readonly string[]> = {
  i: ["aɪ"],
  think: ["θ", "ɪ", "ŋ", "k"],
  three: ["θ", "ɹ", "iː"],
  of: ["ʌ", "v"],
  them: ["ð", "ɛ", "m"],
  are: ["ɑːɹ"],
  coming: ["k", "ʌ", "m", "ɪ", "ŋ"],
  on: ["ɑː", "n"],
  thursday: ["θ", "ɜː", "z", "d", "eɪ"],
};

/** Sounds the mock "user" finds hard, with what they say instead when they miss them. */
const HARD: Record<string, string> = { θ: "t", ð: "d" };
/** Words where the hard sound is missed outright on the first attempt (elsewhere it is close). */
const MISSED = new Set(["think", "them"]);
const SOFT = new Set(["ɜː"]);
const THRESHOLDS = { green: 70, yellow: 45 } as const; // engine scoring.toml [thresholds]
const WORD_MS = 320;

function colorOf(score: number): WordScore["color"] {
  return score >= THRESHOLDS.green ? "green" : score >= THRESHOLDS.yellow ? "yellow" : "red";
}

/**
 * A deterministic, plausible score with all three states in FIRST_SENTENCE. The hard sounds
 * improve with every attempt at the same text, so a test can show progress.
 */
export function mockScore(text: string, accent: Accent, nth: number): SentenceScore {
  const tokens = text.match(/[A-Za-z’']+/g) ?? [];
  let phonemeIdx = 0;
  const words: WordScore[] = tokens.map((token, idx) => {
    const key = token.toLowerCase();
    const expected = LEXICON[key] ?? [...key.replace(/[’']/g, "")];
    const start = idx * WORD_MS;
    const slot = WORD_MS / Math.max(1, expected.length);
    const phonemes: PhonemeScore[] = expected.map((symbol, i) => {
      const substitute = HARD[symbol];
      const hard = substitute !== undefined;
      const steps = MISSED.has(key) ? [28, 62, 84] : [58, 76, 88];
      const score = hard
        ? (steps[Math.min(nth, steps.length) - 1] ?? 88)
        : SOFT.has(symbol)
          ? nth === 1
            ? 56
            : 78
          : 86 + ((key.length * 7 + i * 5) % 10);
      const substituted = hard && nth === 1 && MISSED.has(key);
      return {
        idx: phonemeIdx++,
        expected: symbol,
        detected: substituted ? substitute : symbol,
        score,
        llr: null,
        error_type: substituted ? "substitution" : "none",
        start_ms: Math.round(start + i * slot),
        end_ms: Math.round(start + (i + 1) * slot),
      };
    });
    const scores = phonemes.map((p) => p.score);
    const mean = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length);
    const score = Math.round(0.3 * mean + 0.7 * Math.min(...scores, 100));
    return { idx, word: token, score, color: colorOf(score), start_ms: start, end_ms: start + WORD_MS, phonemes };
  });
  const wordMean = words.reduce((a, w) => a + w.score, 0) / Math.max(1, words.length);
  const overall = 0.85 * wordMean + 0.15 * Math.min(...words.map((w) => w.score), 100);
  return {
    text,
    accent,
    overall_score: Math.round(overall * 10) / 10,
    color: colorOf(overall),
    words,
    free_decode: [],
    duration_ms: words.length * WORD_MS,
    scorer_version: "mock",
    timings: { preprocess_ms: 1, g2p_ms: 1, acoustic_ms: 1, scoring_ms: 1, total_ms: 4 },
  };
}

/** A short valid 16 kHz mono 16-bit WAV (a quiet tone), for /tts. */
export function toneWav(ms = 350, hz = 220, sampleRate = 16_000): Buffer {
  const samples = Math.round((ms / 1000) * sampleRate);
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVEfmt ", 8, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const fade = Math.min(1, i / 400, (samples - i) / 400);
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / sampleRate) * 0.12 * fade * 0x7fff), 44 + i * 2);
  }
  return buf;
}

/* ------------------------------------------------------------------ the mock */

export interface MockRequest {
  method: string;
  /** Path without origin and query, e.g. "/drill/attempts/3/feedback". */
  path: string;
  /** The match when the route was registered with a RegExp, else null. */
  match: RegExpMatchArray | null;
  /** Parsed JSON body, or null. */
  json: unknown;
  /** Text fields of a multipart body (e.g. target_text and accent of an attempt). */
  form: Record<string, string>;
  /** The query string. */
  query: URLSearchParams;
  request: Request;
}

export interface MockResponse {
  /** Default 200. */
  status?: number;
  json?: unknown;
  body?: Buffer;
  contentType?: string;
  /** Answer after this many milliseconds (to see loading states). */
  delayMs?: number;
}

/** Answers a request; returning undefined leaves it to the built-in handler. */
export type MockHandler = (req: MockRequest) => MockResponse | undefined | Promise<MockResponse | undefined>;

/** The canned data. Change it before (or while) the app runs: handlers read it on every call. */
export interface MockState {
  health: HealthResponse;
  settings: UserSettings;
  hasApiKey: boolean;
  /** Answer of POST /settings/api-key/test when a key is saved. */
  apiKeyTest: ApiKeyTestResult;
  usage: SpendStatus;
  sentences: SentencesResponse;
  feedback: DrillFeedbackResponse;
  /** Scores an attempt: `nth` counts the attempts at the same text, from 1. */
  score: (text: string, accent: Accent, nth: number) => SentenceScore;
  guide: GuideResponse;
  /** Answer of GET /drill/attempts/{id}/fluency; null = built from the attempt. */
  fluency: FluencyResponse | null;
  /** GET /analytics/weaknesses for a period in days. */
  weaknesses: (days: number) => WeaknessesResponse;
  recovery: RecoverySession;
  scenarios: ScenarioInfo[];
  /** Every conversation, oldest first. */
  conversations: ConversationDetail[];
  /** How the mock partner behaves on the conversation socket. */
  partner: {
    /** What the transcription "hears" when the user sends a recording. */
    heard: string;
    replies: readonly string[];
    analysis: ConversationTurnAnalysis;
    /** Set to make Claude's corrections unavailable. */
    analysisUnavailable: Unavailable | null;
    /** Set to refuse the next turns (e.g. a recording that is too short). */
    turnError: ConversationEventOf<"error"> | null;
    /** Send the partner's voice with the reply. */
    voice: boolean;
    /** Pause between the events of a turn, to see the intermediate states. */
    stepMs: number;
  };
  /** The wrap-up a conversation gets when it ends. */
  summary: ConversationSummary;
  /** Simulated model downloads: size in bytes and how much each status poll adds. */
  download: { totalBytes: number; stepBytes: number };
}

const UNAVAILABLE_NO_KEY: Unavailable = {
  reason: "no_api_key",
  message: "Serve una chiave API Anthropic: aggiungila nelle Impostazioni.",
};

export interface MockEngineOptions {
  port?: number;
  token?: string;
  /**
   * Replace navigator.mediaDevices.getUserMedia with a tone that lasts `speechMs` and then goes
   * silent (so a hands-free recording stops by itself). `false` keeps the browser's own.
   */
  microphone?: FakeMicrophone | false;
  /** "Today" for the canned history and analytics; defaults to the real date. */
  now?: Date;
}

/** The microphone the page gets instead of a real one. */
export interface FakeMicrophone {
  /** The "voice": a tone that lasts this long, then only the room. */
  speechMs: number;
  /** Amplitude of the voice, 0–1 (default 0.3). A Mac with a low input volume: about 0.004. */
  voice?: number;
  /** Amplitude of the room's steady noise, 0–1 (default 0: digital silence). */
  room?: number;
  /**
   * The inputs the browser lists; the first one is the system's default. Asking for any other
   * id fails as it does for an unplugged device. Default: the Mac's built-in microphone.
   */
  devices?: { deviceId: string; label: string }[];
}

const BUILT_IN_MICROPHONE = { deviceId: "built-in", label: "Microfono MacBook Pro" };

function fakeMicrophone(mic: FakeMicrophone): Required<FakeMicrophone> {
  return { voice: 0.3, room: 0, devices: [BUILT_IN_MICROPHONE], ...mic };
}

/** A recording the app uploaded, as the engine would receive it. */
export interface Upload {
  /** Loudest sample, 0–1. */
  peak: number;
  seconds: number;
}

interface TextRecord {
  count: number;
  last: number;
  lastWords: number[];
  best: number;
  streak: number;
}

interface CustomRoute {
  method: string;
  pattern: string | RegExp;
  handler: MockHandler;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
};

export class MockEngine {
  readonly port: number;
  readonly token: string;
  readonly state: MockState = {
    health: defaultHealth(),
    settings: defaultSettings(),
    hasApiKey: false,
    apiKeyTest: { ok: true, reason: null, message: null },
    usage: { month_usd: 0.42, limit_usd: 5, warning: false, blocked: false },
    sentences: defaultSentences(),
    feedback: defaultFeedback(),
    score: mockScore,
    guide: defaultGuide(),
    fluency: null,
    weaknesses: (days) => defaultWeaknesses(days, this.now),
    recovery: defaultRecovery("en-US"),
    scenarios: defaultScenarios(),
    conversations: [],
    partner: {
      heard: HEARD,
      replies: PARTNER_REPLIES,
      analysis: defaultAnalysis(),
      analysisUnavailable: null,
      turnError: null,
      voice: true,
      stepMs: 0,
    },
    summary: defaultSummary(),
    download: { totalBytes: 900_000_000, stepBytes: 450_000_000 },
  };
  /** Every scored attempt, oldest first (GET /attempts lists them newest first). */
  readonly history: AttemptDetail[] = [];
  /** Every message the app sent on a conversation socket: a string, or "<audio>" for a recording. */
  readonly socketMessages: string[] = [];
  /** While true every conversation socket is closed at once, as if the engine were down. */
  socketsRefused = false;
  /** Conversations cost nothing, so no amount is shown (marketing screenshots must not date). */
  freeConversations = false;
  /** Every request the app made, in order. */
  readonly calls: { method: string; path: string; query: string; json: unknown }[] = [];
  /** Requests no handler answered (they got a 404): a test usually wants this empty. */
  readonly unhandled: string[] = [];
  private readonly custom: CustomRoute[] = [];
  private readonly microphone: FakeMicrophone | false;
  private readonly now: Date;
  private readonly attemptsByText = new Map<string, TextRecord>();
  private readonly downloads = new Map<string, DownloadProgress>();
  private readonly sockets: WebSocketRoute[] = [];
  private attemptId = 0;
  private sentenceId = 100;
  private sessionId = 500;
  private turnId = 0;

  constructor(options: MockEngineOptions = {}) {
    this.port = options.port ?? MOCK_PORT;
    this.token = options.token ?? MOCK_TOKEN;
    this.microphone = options.microphone ?? { speechMs: 600 };
    this.now = options.now ?? new Date();
  }

  /**
   * Fills the history as if the user had practised before: a few drill attempts over the last
   * days (one of them scored by an older engine) and a finished conversation.
   */
  seedHistory(): this {
    const past: readonly (readonly [number, string, number])[] = [
      [6, "He has a huge house on a hill.", 1],
      [4, FIRST_SENTENCE, 1],
      [2, "Please sit in this seat and wait a bit.", 2],
      [1, FIRST_SENTENCE, 2],
    ];
    past.forEach(([daysAgo, text, nth], i) => {
      const detail = this.record(text, "en-US", nth, "drill", null);
      detail.created_at = new Date(this.now.getTime() - daysAgo * 86_400_000).toISOString();
      if (i === 0) {
        detail.comparable = false;
        detail.scorer_version = "0.1.0";
        detail.has_audio = false;
      }
    });
    this.state.conversations.push(seededConversation(this.now, ++this.sessionId));
    return this;
  }

  /** The analytics of someone who has not practised yet: no attempts, no sounds, no trend. */
  withoutPractice(): this {
    const filled = this.state.weaknesses;
    this.state.weaknesses = (days) => {
      const w = filled(days);
      return {
        ...w,
        overview: {
          ...w.overview,
          attempts: 0,
          drill_attempts: 0,
          conversation_turns: 0,
          practice_days: 0,
          streak_days: 0,
          mean_score: null,
          best_score: null,
        },
        sounds: [],
        insertions: [],
        score_trend: [],
        fluency_trend: [],
        grammar: [],
      };
    };
    return this;
  }

  /** Adds `count` older drill attempts, one a day going back, to fill more than one history page. */
  seedAttempts(count: number): this {
    for (let i = 0; i < count; i++) {
      const detail = this.record(`Practice sentence number ${i + 1}.`, "en-US", 2, "drill", null);
      detail.created_at = new Date(this.now.getTime() - (10 + i) * 86_400_000).toISOString();
    }
    return this;
  }

  /** The last request that matched, with its query string and JSON body. */
  last(method: string, pattern: string | RegExp): { query: string; json: unknown } | undefined {
    return this.calls
      .filter((c) => c.method === method.toUpperCase() && matchPath(pattern, c.path) !== undefined)
      .at(-1);
  }

  /** Drops every open conversation socket, as if the engine had gone away. */
  async dropSockets(): Promise<void> {
    await Promise.all(this.sockets.splice(0).map((ws) => ws.close({ code: 1011, reason: "mock drop" })));
  }

  get origin(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** The app URL (relative to baseURL) connected to this mock; `screen` is a hash path. */
  appPath(screen = ""): string {
    return `/?port=${this.port}&token=${this.token}${screen ? `#/${screen}` : ""}`;
  }

  /**
   * Replace or add an endpoint. `pattern` is an exact path or a RegExp tested against the path.
   * The last route registered for a request wins, and all of them win over the built-in ones.
   */
  route(method: string, pattern: string | RegExp, handler: MockHandler): this {
    this.custom.unshift({ method: method.toUpperCase(), pattern, handler });
    return this;
  }

  /** How many requests matched. */
  count(method: string, pattern: string | RegExp): number {
    return this.calls.filter(
      (c) => c.method === method.toUpperCase() && matchPath(pattern, c.path) !== undefined,
    ).length;
  }

  /** Start answering engine requests on this page (call before opening the app). */
  async install(page: Page): Promise<void> {
    await page.route(`${this.origin}/**`, (route) => this.handle(route));
    await page.routeWebSocket(new RegExp(`^ws://127\\.0\\.0\\.1:${this.port}/conversations/\\d+`), (ws) =>
      this.socket(ws),
    );
    if (this.microphone) await page.addInitScript(installFakeMicrophone, fakeMicrophone(this.microphone));
  }

  /** A different microphone for this page (quieter, with room noise, several inputs): before open(). */
  async useMicrophone(page: Page, microphone: FakeMicrophone): Promise<void> {
    await page.addInitScript(installFakeMicrophone, fakeMicrophone(microphone));
  }

  /**
   * Open the app on a screen ("home", "allenamento", "conversazione", "progressi",
   * "impostazioni"). Most suites are about the drill, so that is the default; the app itself
   * opens on the home, which is `""`.
   */
  async open(page: Page, screen = "allenamento"): Promise<void> {
    await page.goto(this.appPath(screen));
  }

  /**
   * Every recording the page sent for scoring, in order. Measured in the page, where the file is
   * built: WebKit does not show a multipart body to page.route().
   */
  async uploads(page: Page): Promise<Upload[]> {
    return page.evaluate(() => Promise.all((window as unknown as { __uploads?: Promise<Upload>[] }).__uploads ?? []));
  }

  /** The device ids the page asked getUserMedia for, in order (null: the system's default). */
  async microphoneRequests(page: Page): Promise<(string | null)[]> {
    return page.evaluate(() => (window as unknown as { __micRequests?: (string | null)[] }).__micRequests ?? []);
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });

    this.calls.push({ method, path, query: new URL(request.url()).search, json: readJson(request) });
    if (request.headers()[TOKEN_HEADER] !== this.token) {
      return route.fulfill({ status: 401, headers: CORS, json: { detail: "Unauthorized" } });
    }

    const req: MockRequest = {
      method,
      path,
      match: null,
      json: readJson(request),
      form: readForm(request),
      query: new URL(request.url()).searchParams,
      request,
    };
    let res: MockResponse | undefined;
    for (const custom of this.custom) {
      if (custom.method !== method) continue;
      const match = matchPath(custom.pattern, path);
      if (match === undefined) continue;
      res = await custom.handler({ ...req, match });
      break;
    }
    res ??= this.builtIn(req);
    if (!res) {
      this.unhandled.push(`${method} ${path}`);
      res = { status: 404, json: { detail: `mock engine: no handler for ${method} ${path}` } };
    }
    if (res.delayMs) await new Promise((done) => setTimeout(done, res.delayMs));
    if (res.body) {
      return route.fulfill({
        status: res.status ?? 200,
        headers: CORS,
        contentType: res.contentType ?? "application/octet-stream",
        body: res.body,
      });
    }
    if (res.json === undefined) return route.fulfill({ status: res.status ?? 200, headers: CORS });
    return route.fulfill({ status: res.status ?? 200, headers: CORS, json: res.json });
  }

  /** The engine's current endpoints (services/engine/engine/api). */
  private builtIn(req: MockRequest): MockResponse | undefined {
    const s = this.state;
    const settings = (): SettingsResponse => ({ settings: s.settings, has_api_key: s.hasApiKey });
    const route = `${req.method} ${req.path}`;

    switch (route) {
      case "GET /health":
        return { json: s.health };
      case "GET /settings":
        return { json: settings() };
      case "PUT /settings": {
        const update = (req.json ?? {}) as UserSettingsUpdate;
        const changes = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== null && v !== undefined));
        s.settings = { ...s.settings, ...changes };
        return { json: settings() };
      }
      case "PUT /settings/api-key": {
        const key = (req.json as { api_key?: unknown } | null)?.api_key;
        if (typeof key !== "string" || !key.startsWith("sk-ant-")) {
          return { status: 422, json: { detail: [{ loc: ["body", "api_key"], msg: "invalid", type: "value_error" }] } };
        }
        s.hasApiKey = true;
        return { json: { has_api_key: true } };
      }
      case "DELETE /settings/api-key":
        s.hasApiKey = false;
        return { json: { has_api_key: false } };
      case "POST /settings/api-key/test":
        return {
          json: s.hasApiKey
            ? s.apiKeyTest
            : ({ ok: false, reason: "no_api_key", message: "Nessuna chiave API salvata." } satisfies ApiKeyTestResult),
        };
      case "GET /usage":
        return { json: s.usage };
      case "POST /tts":
        return { body: toneWav(), contentType: "audio/wav" };
      case "GET /drill/sentences":
        return { json: s.sentences };
      case "POST /drill/sentences": {
        const text = (req.json as { text?: unknown } | null)?.text;
        const parts = typeof text === "string" ? (text.match(/[^.!?]+[.!?]*/g) ?? []) : [];
        const created: UserSentence[] = parts
          .map((p) => p.trim())
          .filter((p) => /[A-Za-z]/.test(p))
          .map((p) => ({ id: this.sentenceId++, text: p }));
        if (created.length === 0) return { status: 422, json: { detail: "no English words" } };
        s.sentences = { ...s.sentences, user_sentences: [...s.sentences.user_sentences, ...created] };
        return { json: created };
      }
      case "POST /drill/attempts":
        return { json: this.attempt(req) };
      case "GET /phonetics/guide":
        return { json: s.guide };
      case "POST /drill/generate":
        return { json: this.generate(req) };
      case "GET /attempts":
        return { json: this.listAttempts(req) };
      case "DELETE /recordings": {
        const kept = this.history.filter((a) => a.has_audio);
        kept.forEach((a) => (a.has_audio = false));
        return { json: { removed: kept.length } };
      }
      case "GET /analytics/weaknesses":
        return { json: s.weaknesses(Number(req.query.get("days") ?? 30)) };
      case "POST /recovery-sessions":
        return { json: s.recovery };
      case "GET /models/status":
        return { json: this.models(true) };
      case "POST /models/download": {
        for (const c of s.health.components) {
          if (c.status === "not_downloaded") {
            this.downloads.set(c.name, { state: "downloading", bytes_done: 0, bytes_total: s.download.totalBytes });
          } else if (c.status === "error") {
            c.status = "ready";
            c.error = null;
          }
        }
        return { status: 202, json: this.models(false) };
      }
      case "GET /conversations/scenarios":
        return { json: s.scenarios };
      case "GET /conversations":
        return { json: [...s.conversations].reverse().map(listItem) };
      case "POST /conversations":
        return { json: this.startConversation(req) };
    }

    const sentence = /^\/drill\/sentences\/(\d+)$/.exec(req.path);
    if (req.method === "DELETE" && sentence) {
      const id = Number(sentence[1]);
      s.sentences = {
        ...s.sentences,
        user_sentences: s.sentences.user_sentences.filter((u) => u.id !== id),
        generated_sentences: s.sentences.generated_sentences.filter((g) => g.id !== id),
      };
      return { status: 204 };
    }
    if (req.method === "GET" && /^\/drill\/attempts\/\d+\/feedback$/.test(req.path)) {
      return { json: s.feedback };
    }
    const fluency = /^\/drill\/attempts\/(\d+)\/fluency$/.exec(req.path);
    if (req.method === "GET" && fluency) {
      const attempt = this.history.find((a) => a.attempt_id === Number(fluency[1]));
      if (!attempt) return { status: 404, json: { detail: "attempt not found" } };
      attempt.fluency ??= fluencyMetrics(attempt.words.length);
      return {
        json:
          s.fluency ??
          ({
            status: "ok",
            reason: null,
            message: null,
            transcript: attempt.text,
            metrics: attempt.fluency,
            word_check: { missing: [], extra: [] },
          } satisfies FluencyResponse),
      };
    }
    const attempt = /^\/attempts\/(\d+)(\/audio)?$/.exec(req.path);
    if (req.method === "GET" && attempt) {
      const found = this.history.find((a) => a.attempt_id === Number(attempt[1]));
      if (!found) return { status: 404, json: { detail: "attempt not found" } };
      if (!attempt[2]) return { json: found };
      return found.has_audio
        ? { body: toneWav(), contentType: "audio/wav" }
        : { status: 404, json: { detail: "recording deleted" } };
    }
    const conversation = /^\/conversations\/(\d+)(\/end)?$/.exec(req.path);
    if (conversation) {
      const found = s.conversations.find((c) => c.session_id === Number(conversation[1]));
      if (!found) return { status: 404, json: { detail: "conversation not found" } };
      if (req.method === "GET" && !conversation[2]) return { json: found };
      if (req.method === "POST" && conversation[2]) {
        found.ended_at ??= new Date().toISOString();
        found.summary ??= s.summary;
        return { json: found };
      }
    }
    return undefined;
  }

  /** Scores a text and files it in the history, like the engine does for every attempt. */
  private record(
    text: string,
    accent: Accent,
    nth: number,
    mode: AttemptListItem["mode"],
    sessionTitle: string | null,
  ): AttemptDetail {
    const result = this.state.score(text, accent, nth);
    const detail: AttemptDetail = {
      attempt_id: ++this.attemptId,
      session_id: 1,
      mode,
      accent,
      created_at: new Date().toISOString(),
      text,
      session_title: sessionTitle,
      overall_score: result.overall_score,
      color: result.color,
      comparable: true,
      has_audio: true,
      target_text: mode === "drill" ? text : null,
      transcript: mode === "conversation" ? text : null,
      scorer_version: result.scorer_version,
      words: result.words,
      focus: focusFor(result, this.state.guide),
      fluency: mode === "conversation" ? fluencyMetrics(result.words.length) : null,
    };
    this.history.push(detail);
    return detail;
  }

  private listAttempts(req: MockRequest): AttemptListResponse {
    const limit = Number(req.query.get("limit") ?? 30);
    const offset = Number(req.query.get("offset") ?? 0);
    const mode = req.query.get("mode");
    const all = [...this.history]
      .filter((a) => mode === null || a.mode === mode)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.attempt_id - a.attempt_id);
    const items: AttemptListItem[] = all.slice(offset, offset + limit).map((a) => ({
      attempt_id: a.attempt_id,
      session_id: a.session_id,
      mode: a.mode,
      accent: a.accent,
      created_at: a.created_at,
      text: a.text,
      session_title: a.session_title,
      overall_score: a.overall_score,
      color: a.color,
      comparable: a.comparable,
      has_audio: a.has_audio,
    }));
    return { items, total: all.length, limit, offset };
  }

  private generate(req: MockRequest): GenerateResponse {
    const s = this.state;
    if (!s.hasApiKey) return { status: "unavailable", unavailable: UNAVAILABLE_NO_KEY, sentences: [] };
    const body = (req.json ?? {}) as { target_phonemes?: string[]; level?: string; accent?: Accent };
    const texts = ["Three thirsty thrushes think things through.", "The thief thanked them both on Thursday."];
    const level = body.level === "A2" || body.level === "B2" || body.level === "C1" ? body.level : "B1";
    s.sentences = {
      ...s.sentences,
      generated_sentences: [
        ...s.sentences.generated_sentences,
        ...texts.map((text) => ({
          id: this.sentenceId++,
          text,
          target_phonemes: body.target_phonemes ?? [],
          level,
          accent: body.accent ?? s.settings.accent,
        })),
      ],
    };
    return {
      status: "ok",
      unavailable: null,
      sentences: texts.map((text) => ({ text, target_phonemes: body.target_phonemes ?? [], level, source: "claude" })),
    };
  }

  /** `advance`: a status poll moves every running download forward; a finished one is ready. */
  private models(advance: boolean): ModelsStatusResponse {
    const s = this.state;
    const models = s.health.components.map((c) => {
      let download = this.downloads.get(c.name) ?? { state: "idle" as const, bytes_done: 0, bytes_total: null };
      if (advance && download.state === "downloading") {
        const total = download.bytes_total ?? s.download.totalBytes;
        const done = Math.min(total, download.bytes_done + s.download.stepBytes);
        download = done >= total ? { state: "done", bytes_done: total, bytes_total: total } : { ...download, bytes_done: done };
        this.downloads.set(c.name, download);
        if (download.state === "done") c.status = "ready";
      }
      return {
        name: c.name,
        repo_id: `mock/${c.name}`,
        status: c.status,
        error: c.error ?? null,
        load_seconds: c.load_seconds ?? null,
        download,
      };
    });
    return {
      models,
      all_ready: models.every((m) => m.status === "ready"),
      missing: models.filter((m) => m.status === "not_downloaded").map((m) => m.name),
    };
  }

  private startConversation(req: MockRequest): ConversationStart {
    const s = this.state;
    if (!s.hasApiKey) return { status: "unavailable", unavailable: UNAVAILABLE_NO_KEY, conversation: null };
    const body = (req.json ?? {}) as { scenario_id?: string | null; custom_prompt?: string | null; accent?: Accent };
    const scenario = s.scenarios.find((sc) => sc.id === body.scenario_id) ?? null;
    const conversation: ConversationDetail = {
      session_id: ++this.sessionId,
      title: scenario?.title_it ?? "Scenario libero",
      scenario_id: scenario?.id ?? null,
      custom_prompt: scenario ? null : (body.custom_prompt ?? null),
      accent: body.accent ?? s.settings.accent,
      started_at: new Date().toISOString(),
      ended_at: null,
      cost_usd: this.freeConversations ? 0 : 0.002,
      summary: null,
      turns: [
        {
          turn_id: ++this.turnId,
          idx: 0,
          role: "assistant",
          text: (scenario && OPENING_LINES[scenario.id]) ?? CUSTOM_OPENING,
          attempt_id: null,
          overall_score: null,
          color: null,
          fluency: null,
          analysis: null,
        },
      ],
    };
    s.conversations.push(conversation);
    return { status: "ok", unavailable: null, conversation };
  }

  /** The conversation protocol (engine/api/routes_conversation.py), one turn at a time. */
  private socket(ws: WebSocketRoute): void {
    const url = new URL(ws.url());
    const id = Number(/\/conversations\/(\d+)/.exec(url.pathname)?.[1]);
    const conversation = this.state.conversations.find((c) => c.session_id === id);
    if (this.socketsRefused || url.searchParams.get("token") !== this.token || !conversation) {
      void ws.close({ code: 4401, reason: "unauthorized" });
      return;
    }
    this.sockets.push(ws);
    const send = (event: ConversationEvent) => ws.send(JSON.stringify(event));
    send({ type: "ready", session_id: id });
    ws.onMessage((message) => {
      if (typeof message !== "string") {
        this.socketMessages.push("<audio>");
        void this.turn(conversation, send, this.state.partner.heard, true);
        return;
      }
      this.socketMessages.push(message);
      const parsed = JSON.parse(message) as ConversationClientMessage;
      if (parsed.type === "ping") return send({ type: "pong" });
      void this.turn(conversation, send, parsed.text, false);
    });
  }

  private async turn(
    conversation: ConversationDetail,
    send: (event: ConversationEvent) => void,
    text: string,
    spoken: boolean,
  ): Promise<void> {
    const partner = this.state.partner;
    const step = () => new Promise((done) => setTimeout(done, partner.stepMs));
    if (partner.turnError) {
      send(partner.turnError);
      send({ type: "turn_done", turn_id: null });
      return;
    }

    const turnId = ++this.turnId;
    const idx = conversation.turns.length;
    const fluency = spoken ? fluencyMetrics(text.split(/\s+/).length) : null;
    send({ type: "transcript", turn_id: turnId, turn_idx: idx, text, spoken, fluency });
    await step();

    const attempt = spoken ? this.record(text, conversation.accent, 1, "conversation", conversation.title) : null;
    if (attempt) {
      attempt.session_id = conversation.session_id;
      send({
        type: "pronunciation",
        turn_id: turnId,
        attempt_id: attempt.attempt_id,
        result: this.state.score(text, conversation.accent, 1),
        focus: attempt.focus,
      });
      await step();
    }

    const userTurns = conversation.turns.filter((t) => t.role === "user").length;
    const reply = partner.replies[userTurns % partner.replies.length] ?? "I see.";
    const half = Math.ceil(reply.length / 2);
    send({ type: "reply_text_delta", text: reply.slice(0, half) });
    await step();
    send({ type: "reply_text_delta", text: reply.slice(half) });
    if (partner.voice) {
      send({ type: "reply_audio_chunk", seq: 0, text: reply, sample_rate: 16_000, audio_b64: toneWav().toString("base64") });
    }
    const replyId = ++this.turnId;
    send({ type: "reply_done", turn_id: replyId, turn_idx: idx + 1, text: reply });
    await step();

    const analysis = partner.analysisUnavailable ? null : partner.analysis;
    if (partner.analysisUnavailable) {
      send({ type: "analysis_unavailable", turn_id: turnId, ...partner.analysisUnavailable });
    } else {
      send({ type: "analysis_ready", turn_id: turnId, analysis: partner.analysis });
    }
    if (!this.freeConversations) {
      conversation.cost_usd = Number((conversation.cost_usd + 0.004).toFixed(3));
    }
    send({ type: "cost", session_usd: conversation.cost_usd, spend_warning: false });

    conversation.turns.push(
      {
        turn_id: turnId,
        idx,
        role: "user",
        text,
        attempt_id: attempt?.attempt_id ?? null,
        overall_score: attempt?.overall_score ?? null,
        color: attempt?.color ?? null,
        fluency,
        analysis,
      },
      {
        turn_id: replyId,
        idx: idx + 1,
        role: "assistant",
        text: reply,
        attempt_id: null,
        overall_score: null,
        color: null,
        fluency: null,
        analysis: null,
      },
    );
    send({ type: "turn_done", turn_id: turnId });
  }

  private attempt(req: MockRequest): DrillAttemptResponse {
    const text = req.form.target_text ?? FIRST_SENTENCE;
    const accent: Accent = req.form.accent === "en-GB" ? "en-GB" : "en-US";
    const before = this.attemptsByText.get(text);
    const nth = (before?.count ?? 0) + 1;
    const detail = this.record(text, accent, nth, "drill", null);
    const result = this.state.score(text, accent, nth);
    // engine app.toml [drill]: a green attempt has no red word; two in a row master the sentence.
    const green = result.color === "green" && result.words.every((w) => w.color !== "red");
    const streak = green ? (before?.streak ?? 0) + 1 : 0;
    this.attemptsByText.set(text, {
      count: nth,
      last: result.overall_score,
      lastWords: result.words.map((w) => w.score),
      best: Math.max(before?.best ?? 0, result.overall_score),
      streak,
    });
    return {
      attempt_id: detail.attempt_id,
      session_id: Number(req.form.session_id ?? 1),
      previous_overall_score: before?.last ?? null,
      previous_word_scores: before?.lastWords ?? null,
      best_previous_score: before?.best ?? null,
      green_streak: streak,
      mastered: streak >= 2,
      focus: detail.focus,
      result,
    };
  }
}

function listItem(c: ConversationDetail): ConversationListItem {
  const scored = c.turns.filter((t) => t.overall_score !== null);
  return {
    session_id: c.session_id,
    title: c.title,
    scenario_id: c.scenario_id,
    accent: c.accent,
    started_at: c.started_at,
    ended_at: c.ended_at,
    user_turns: c.turns.filter((t) => t.role === "user").length,
    mean_score: scored.length
      ? scored.reduce((sum, t) => sum + (t.overall_score ?? 0), 0) / scored.length
      : null,
  };
}

function matchPath(pattern: string | RegExp, path: string): RegExpMatchArray | null | undefined {
  if (typeof pattern === "string") return pattern === path ? null : undefined;
  return pattern.exec(path) ?? undefined;
}

function readJson(request: Request): unknown {
  try {
    return request.postDataJSON() as unknown;
  } catch {
    return null;
  }
}

/** Text fields of a multipart/form-data body; file parts are skipped. */
function readForm(request: Request): Record<string, string> {
  const boundary = /boundary=(.+)$/.exec(request.headers()["content-type"] ?? "")?.[1];
  const body = request.postDataBuffer();
  if (!boundary || !body) return {};
  const fields: Record<string, string> = {};
  for (const part of body.toString("latin1").split(`--${boundary}`)) {
    const head = /name="([^"]+)"(; filename=)?[^]*?\r\n\r\n/.exec(part);
    if (!head?.[1] || head[2]) continue;
    const value = part.slice((head.index ?? 0) + head[0].length).replace(/\r\n$/, "");
    fields[head[1]] = Buffer.from(value, "latin1").toString("utf8");
  }
  return fields;
}

/**
 * Runs in the page before the app: a microphone that "speaks" a tone, then leaves only the room.
 * It also lists the inputs, notes on `window.__micRequests` which one each recording asked for,
 * and measures on `window.__uploads` every WAV file the app puts in a form to upload.
 */
function installFakeMicrophone(mic: Required<FakeMicrophone>): void {
  const page = window as unknown as {
    __micRequests: (string | null)[];
    __uploads?: Promise<{ peak: number; seconds: number }>[];
  };
  const requests: (string | null)[] = [];
  page.__micRequests = requests;
  if (!page.__uploads) {
    const uploads: Promise<{ peak: number; seconds: number }>[] = [];
    page.__uploads = uploads;
    type AppendArgs = [name: string, value: string | Blob, fileName?: string];
    const append = FormData.prototype.append as (this: FormData, ...args: AppendArgs) => void;
    FormData.prototype.append = function (this: FormData, ...args: AppendArgs) {
      const [name, value] = args;
      if (name === "audio" && value instanceof Blob) {
        uploads.push(
          value.arrayBuffer().then((bytes) => {
            // 16-bit PCM mono after a 44-byte header, as the app encodes it.
            const header = 44;
            const view = new DataView(bytes);
            let peak = 0;
            for (let i = header; i + 1 < view.byteLength; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
            return { peak: peak / 0x8000, seconds: (view.byteLength - header) / 2 / view.getUint32(24, true) };
          }),
        );
      }
      append.apply(this, args);
    };
  }
  // On the prototype: WebKit does not keep an own property set on navigator.mediaDevices.
  MediaDevices.prototype.getUserMedia = async (constraints) => {
    const audio = typeof constraints?.audio === "object" ? constraints.audio : {};
    const asked = audio.deviceId;
    const exact = typeof asked === "object" && !Array.isArray(asked) ? asked.exact : undefined;
    const wanted = typeof exact === "string" ? exact : null;
    const device = wanted === null ? mic.devices[0] : mic.devices.find((d) => d.deviceId === wanted);
    if (!device) throw new DOMException("no such input", "OverconstrainedError");
    requests.push(wanted);

    const ctx = new AudioContext();
    const out = ctx.createMediaStreamDestination();
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = 180;
    gain.gain.value = mic.voice;
    gain.gain.setValueAtTime(0, ctx.currentTime + mic.speechMs / 1000);
    tone.connect(gain).connect(out);
    tone.start();
    if (mic.room > 0) {
      const hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * mic.room;
      const room = ctx.createBufferSource();
      room.buffer = hiss;
      room.loop = true;
      room.connect(out);
      room.start();
    }
    for (const track of out.stream.getAudioTracks()) {
      Object.defineProperty(track, "label", { value: device.label });
    }
    return out.stream;
  };
  MediaDevices.prototype.enumerateDevices = async () =>
    mic.devices.map((d) => {
      const info = { deviceId: d.deviceId, groupId: "", kind: "audioinput" as const, label: d.label };
      return { ...info, toJSON: () => info };
    });
}

/* ------------------------------------------------------------------ test fixture */

/**
 * `test` with a `mock` fixture: a MockEngine already installed on the page. After each test it
 * fails if the app called an endpoint the mock does not know (add it to builtIn, or route() it).
 */
export const test = base.extend<{ mock: MockEngine }>({
  mock: async ({ page }, provide) => {
    const mock = new MockEngine();
    await mock.install(page);
    await provide(mock);
    expect(mock.unhandled, "engine requests without a mock handler").toEqual([]);
  },
});

export { expect };
