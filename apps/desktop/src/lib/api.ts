// Typed calls to the engine. Types come from the engine's OpenAPI schema (packages/contracts).
import type {
  Accent,
  ApiKeyTestResult,
  AttemptDetail,
  AttemptListItem,
  AttemptListResponse,
  AudioError,
  ConversationCreate,
  ConversationDetail,
  ConversationListItem,
  ConversationStart,
  DrillAttemptResponse,
  DrillFeedbackResponse,
  FluencyResponse,
  GenerateRequest,
  GenerateResponse,
  GuideResponse,
  HealthResponse,
  ModelsStatusResponse,
  RecoveryRequest,
  RecoverySession,
  ScenarioInfo,
  SentencesResponse,
  SettingsResponse,
  SpendStatus,
  UserSentence,
  UserSettingsUpdate,
  WeaknessesResponse,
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
    /** Pace, pauses and fillers of an attempt: computed by the engine on first request. */
    fluency: async (attemptId: number): Promise<FluencyResponse> =>
      unwrap(
        await client.GET("/drill/attempts/{attempt_id}/fluency", {
          params: { path: { attempt_id: attemptId } },
        }),
      ),
    guide: async (): Promise<GuideResponse> => unwrap(await client.GET("/phonetics/guide")),
    generate: async (request: GenerateRequest): Promise<GenerateResponse> =>
      unwrap(await client.POST("/drill/generate", { body: request })),

    attempts: async (
      limit: number,
      offset: number,
      mode?: AttemptListItem["mode"],
    ): Promise<AttemptListResponse> =>
      unwrap(await client.GET("/attempts", { params: { query: { limit, offset, mode } } })),
    attemptDetail: async (attemptId: number): Promise<AttemptDetail> =>
      unwrap(
        await client.GET("/attempts/{attempt_id}", { params: { path: { attempt_id: attemptId } } }),
      ),
    attemptAudio: async (attemptId: number): Promise<Blob> =>
      unwrap(
        await client.GET("/attempts/{attempt_id}/audio", {
          params: { path: { attempt_id: attemptId } },
          parseAs: "blob",
        }),
      ),
    /** Deletes every saved recording; scores stay. Resolves to the number of files removed. */
    deleteRecordings: async (): Promise<number> =>
      unwrap(await client.DELETE("/recordings")).removed,

    weaknesses: async (days: number): Promise<WeaknessesResponse> =>
      unwrap(await client.GET("/analytics/weaknesses", { params: { query: { days } } })),
    /** A session on the given sounds, or on the weakest ones of the user's history. */
    recovery: async (request: Partial<RecoveryRequest> = {}): Promise<RecoverySession> =>
      unwrap(await client.POST("/recovery-sessions", { body: { use_claude: true, ...request } })),

    modelsStatus: async (): Promise<ModelsStatusResponse> =>
      unwrap(await client.GET("/models/status")),
    /** Starts downloading every missing model; poll modelsStatus() for progress. */
    downloadModels: async (): Promise<ModelsStatusResponse> =>
      unwrap(await client.POST("/models/download", { body: {} })),

    scenarios: async (): Promise<ScenarioInfo[]> =>
      unwrap(await client.GET("/conversations/scenarios")),
    conversations: async (): Promise<ConversationListItem[]> =>
      unwrap(await client.GET("/conversations")),
    startConversation: async (request: ConversationCreate): Promise<ConversationStart> =>
      unwrap(await client.POST("/conversations", { body: request })),
    conversation: async (sessionId: number): Promise<ConversationDetail> =>
      unwrap(
        await client.GET("/conversations/{session_id}", {
          params: { path: { session_id: sessionId } },
        }),
      ),
    endConversation: async (sessionId: number): Promise<ConversationDetail> =>
      unwrap(
        await client.POST("/conversations/{session_id}/end", {
          params: { path: { session_id: sessionId } },
        }),
      ),
    /**
     * Address of a conversation's WebSocket. A browser cannot set headers on a WebSocket, so the
     * token travels in the query string (the engine checks it, and the page origin, itself).
     */
    conversationSocketUrl: (sessionId: number): string =>
      `${conn.baseUrl.replace(/^http/, "ws")}/conversations/${sessionId}?token=${encodeURIComponent(conn.token)}`,
  };
}

export type Api = ReturnType<typeof makeApi>;

function isAudioError(x: unknown): x is AudioError {
  return typeof x === "object" && x !== null && "code" in x && "message" in x;
}
