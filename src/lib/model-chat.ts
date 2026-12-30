// SPDX-License-Identifier: AGPL-3.0-only
import type { AiField, AiPurpose } from "./ai-policy.ts"

export const openAiModels = ["gpt-6.2-sol", "gpt-6.3-astra"] as const
export type OpenAiModel = typeof openAiModels[number]
export const modelFor = (purpose: AiPurpose): OpenAiModel =>
  purpose === "review" ? "gpt-6.3-astra" : "gpt-6.2-sol"

export type ModelChatOptions = {
  organisationId: string
  projectId: string
  contractId: string
  fields: AiField[]
  purposes: AiPurpose[]
}
export type ModelQuestion = {
  purpose: AiPurpose
  field: AiField
  revision: number
  clause?: string
  question: string
}
export type ModelResult =
  | { status: "preview"; model: OpenAiModel; bytes: number; input: string; instructions: string
      maxPence: number; pencePerDollar: number; approval: string }
  | { status: "answered"; model: OpenAiModel; text: string; pence: number; inputTokens: number; outputTokens: number }
  | { status: "denied" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" | "uncertain" }
