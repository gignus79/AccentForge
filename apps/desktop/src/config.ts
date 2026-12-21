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
} as const;

export const TTS_SPEEDS = [0.7, 0.85, 1.0] as const; // engine app.toml [user_limits]
