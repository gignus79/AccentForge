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
