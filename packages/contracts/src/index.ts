// Friendly aliases over the generated OpenAPI types (src/schema.ts, from `make contracts`).
import type { components, paths } from "./schema";

export type { components, paths };

type S = components["schemas"];

export type HealthResponse = S["HealthResponse"];
export type ComponentStatus = S["ComponentStatus"];
export type UserSettings = S["UserSettings"];
export type UserSettingsUpdate = S["UserSettingsUpdate"];
export type SettingsResponse = S["SettingsResponse"];
export type ApiKeyTestResult = S["ApiKeyTestResult"];
export type SpendStatus = S["SpendStatus"];
export type SentenceScore = S["SentenceScore"];
export type WordScore = S["WordScore"];
export type PhonemeScore = S["PhonemeScore"];
export type DrillAttemptResponse = S["DrillAttemptResponse"];
export type DrillFeedbackResponse = S["DrillFeedbackResponse"];
export type DrillFeedback = S["DrillFeedback"];
export type PhonemeIssue = S["PhonemeIssue"];
export type AudioError = S["AudioError"];
export type SentencesResponse = S["SentencesResponse"];
export type SentenceGroup = S["SentenceGroup"];
export type UserSentence = S["UserSentence"];
export type Accent = UserSettings["accent"];

// Correction loop
export type FocusItem = S["FocusItem"];
export type FluencyResponse = S["FluencyResponse"];
export type FluencyMetrics = S["FluencyMetrics"];
export type WordCheck = S["WordCheck"];
export type GuideResponse = S["GuideResponse"];
export type PhonemeTip = S["PhonemeTip"];
export type InsertionTip = S["InsertionTip"];
export type GeneratedSentence = S["GeneratedSentenceOut"];
export type Unavailable = S["Unavailable"];

// History and progress
export type AttemptListItem = S["AttemptListItem"];
export type AttemptListResponse = S["AttemptListResponse"];
export type AttemptDetail = S["AttemptDetail"];
export type WeaknessesResponse = S["WeaknessesResponse"];
export type SoundStat = S["SoundStat"];
export type InsertionStat = S["InsertionStat"];
export type GrammarStat = S["GrammarStat"];
export type DayScore = S["DayScore"];
export type FluencyDay = S["FluencyDay"];
export type ProgressOverview = S["Overview"];
export type RecoveryRequest = S["RecoveryRequest"];
export type RecoverySession = S["RecoverySession"];
export type RecoveryTarget = S["RecoveryTarget"];
export type PracticeSentence = S["PracticeSentence"];
export type GenerateRequest = S["GenerateRequest"];
export type GenerateResponse = S["GenerateResponse"];

// Models
export type ModelsStatusResponse = S["ModelsStatusResponse"];
export type ModelStatus = S["ModelStatus"];
export type DownloadProgress = S["DownloadProgress"];

// Conversation
export type ScenarioInfo = S["ScenarioInfo"];
export type ConversationCreate = S["ConversationCreate"];
export type ConversationStart = S["ConversationStart"];
export type ConversationDetail = S["ConversationDetail"];
export type ConversationListItem = S["ConversationListItem"];
export type ConversationTurn = S["TurnOut"];
export type ConversationTurnAnalysis = S["ConversationTurnAnalysis"];
export type GrammarIssue = S["GrammarIssue"];
export type ConversationSummary = S["SummaryOut"];
export type PracticeSound = S["PracticeSound"];

// WebSocket /conversations/{id}: what the engine sends and what the app may send
export type ConversationEvent = S["ConversationProtocol"]["server_events"][number];
export type ConversationClientMessage = S["ConversationProtocol"]["client_messages"][number];
export type ConversationEventOf<T extends ConversationEvent["type"]> = Extract<
  ConversationEvent,
  { type: T }
>;
