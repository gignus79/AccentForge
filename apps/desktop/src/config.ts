// UI tunables, kept in one place (no magic numbers in components).

export const ENGINE = {
  tokenHeader: "X-Engine-Token", // engine app.toml [server] token_header
  statusWaitMs: 2_000, // each engine_status call waits at most this long
  healthPollMs: 1_000, // while models are loading
} as const;

export const AUDIO = {
  targetSampleRate: 16_000, // PRD §3.1: WAV PCM 16 kHz mono 16-bit
  autoStopSilenceMs: 1_500, // PRD §5.2: stop after 1.5 s of silence
  silenceDbfs: -45, // a chunk quieter than this (RMS) counts as silence
  minSpeechMs: 250, // auto-stop only once some speech was heard
  maxRecordSeconds: 15, // engine scoring.toml [audio] max_seconds_drill
  meterFloorDbfs: -60, // level meters show nothing below this
  timerTickMs: 200, // refresh of the recording timer
} as const;

/** Spoken turns of a conversation: longer than a drill sentence, with pauses to think. */
export const CONVERSATION = {
  maxRecordSeconds: 30, // engine app.toml [conversation] max_seconds
  autoStopSilenceMs: 2_200, // people pause mid-sentence when they improvise
  maxTextChars: 500, // engine app.toml [conversation] max_text_chars
  customPromptMaxChars: 600, // engine app.toml [conversation] custom_prompt_max_chars
  reconnectMs: 1_500, // wait before reopening a dropped socket
  maxReconnects: 3,
} as const;

export const TTS_SPEEDS = [0.7, 0.85, 1.0] as const; // engine app.toml [user_limits]
export const TTS = { maxChars: 300 } as const; // engine app.toml [tts] max_chars

/**
 * Color of a single phoneme chip. Words and sentences get their color from the engine; phonemes
 * only carry a score, so the UI mirrors engine scoring.toml [thresholds] here.
 */
export const SCORE = {
  green: 70,
  yellow: 45,
  max: 100,
} as const;

export const RETENTION_DAYS = { min: 1, max: 365 } as const; // engine app.toml [user_limits]

/** Progress screen. */
export const PROGRESS = {
  periods: [7, 30, 90] as const, // days; engine app.toml [analytics] default_days = 30
  defaultPeriod: 30,
  historyPageSize: 20,
  soundsShown: 6, // weakest sounds listed before "show all"
} as const;

/** Trend charts (src/components/TrendChart.tsx). Lengths in CSS pixels. */
export const CHART = {
  height: { md: 232, sm: 148 },
  margin: { top: 20, right: 18, bottom: 28, left: 40 },
  tickCount: 4,
  label: { charPx: 6.6, height: 16, inset: 6, clearance: 7 }, // reference-line labels (text-xs)
  dotsUpTo: 31, // a dot on every day up to this many points; beyond, only the line and its end
  middleLabelFromWidth: 420, // a third date under the axis when the plot is at least this wide
} as const;

export const MODELS = {
  statusPollMs: 1_000, // while a download is running
} as const;

export const UI = {
  themeStorageKey: "accentforge.theme",
  toastMs: 4_000, // how long a visible status message stays on screen
  wordAttemptsShown: 6, // recent scores listed while practising a single word
  minimalPairsShown: 3, // pairs of a sound card listed before the rest
  wordSlicePadMs: 60, // margin around a word cut from the sentence recording
} as const;
