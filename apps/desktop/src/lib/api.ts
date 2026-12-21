// Typed calls to the engine. Types come from the engine's OpenAPI schema (packages/contracts).
import type {
  Accent,
  ApiKeyTestResult,
  AudioError,
  DrillAttemptResponse,
  DrillFeedbackResponse,
  HealthResponse,
  SentencesResponse,
  SettingsResponse,
  SpendStatus,
  UserSentence,
  UserSettingsUpdate,
  paths,
} from "@accentforge/contracts";
import createClient from "openapi-fetch";
import { ENGINE } from "../config";
import type { EngineConnection } from "./engine";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(`HTTP ${status}`);
  }
}

function unwrap<T>(res: { data?: T; error?: unknown; response: Response }): T {
  if (res.data === undefined) throw new ApiError(res.response.status, res.error);
  return res.data;
}

export type AttemptOutcome =
  | { ok: true; attempt: DrillAttemptResponse }
  | { ok: false; audioError: AudioError }
  | { ok: false; status: number; message: string };

export function makeApi(conn: EngineConnection) {
  const client = createClient<paths>({ baseUrl: conn.baseUrl });
  client.use({
    onRequest({ request }) {
      request.headers.set(ENGINE.tokenHeader, conn.token);
      return request;
    },
  });

  return {
    health: async (): Promise<HealthResponse> => unwrap(await client.GET("/health")),

    settings: async (): Promise<SettingsResponse> => unwrap(await client.GET("/settings")),
    saveSettings: async (update: UserSettingsUpdate): Promise<SettingsResponse> =>
      unwrap(await client.PUT("/settings", { body: update })),
    saveApiKey: async (apiKey: string) =>
      unwrap(await client.PUT("/settings/api-key", { body: { api_key: apiKey } })),
    deleteApiKey: async () => unwrap(await client.DELETE("/settings/api-key")),
    testApiKey: async (): Promise<ApiKeyTestResult> =>
      unwrap(await client.POST("/settings/api-key/test")),
    usage: async (): Promise<SpendStatus> => unwrap(await client.GET("/usage")),

    tts: async (text: string, accent: Accent, speed: number): Promise<Blob> =>
      unwrap(await client.POST("/tts", { body: { text, accent, speed }, parseAs: "blob" })),

    sentences: async (): Promise<SentencesResponse> => unwrap(await client.GET("/drill/sentences")),
    addSentences: async (text: string): Promise<UserSentence[]> =>
      unwrap(await client.POST("/drill/sentences", { body: { text } })),
    deleteSentence: async (id: number): Promise<void> => {
      const res = await client.DELETE("/drill/sentences/{sentence_id}", {
        params: { path: { sentence_id: id } },
      });
      if (!res.response.ok) throw new ApiError(res.response.status, res.error);
    },

    /** Multipart upload: sent with fetch directly, the typed client does not build FormData. */
    attempt: async (
      wav: Blob,
      targetText: string,
      accent: Accent,
      sessionId: number | null,
    ): Promise<AttemptOutcome> => {
      const form = new FormData();
      form.append("audio", wav, "attempt.wav");
      form.append("target_text", targetText);
      form.append("accent", accent);
      if (sessionId !== null) form.append("session_id", String(sessionId));
      const res = await fetch(`${conn.baseUrl}/drill/attempts`, {
        method: "POST",
        headers: { [ENGINE.tokenHeader]: conn.token },
        body: form,
      });
      const body: unknown = await res.json().catch(() => null);
      if (res.ok) return { ok: true, attempt: body as DrillAttemptResponse };
      const detail = (body as { detail?: unknown } | null)?.detail;
      if (res.status === 422 && isAudioError(detail)) return { ok: false, audioError: detail };
      return { ok: false, status: res.status, message: typeof detail === "string" ? detail : "" };
    },

    feedback: async (attemptId: number): Promise<DrillFeedbackResponse> =>
      unwrap(
        await client.GET("/drill/attempts/{attempt_id}/feedback", {
          params: { path: { attempt_id: attemptId } },
        }),
      ),
  };
}

export type Api = ReturnType<typeof makeApi>;

function isAudioError(x: unknown): x is AudioError {
  return typeof x === "object" && x !== null && "code" in x && "message" in x;
}
