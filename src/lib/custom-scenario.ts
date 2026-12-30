// SPDX-License-Identifier: AGPL-3.0-only
import type { ReasoningDepth } from "./model-chat.ts"

export const criterionKeys = ["first", "second", "third"] as const
export type CriterionKey = typeof criterionKeys[number]
export type CustomScenario = {
  title: string
  event: string
  risk: string
  wording: string
  triggers: string[]
  criteria: { question: string; phrases: string[] }[]
}
export type CustomSpec = {
  topic: "custom"
  custom: CustomScenario
  safeguards: CriterionKey[]
  scope: "all" | "relevant"
}
export type GeneratorRequest = { description: string; route: string; depth: ReasoningDepth; revision: number }
export type GeneratorResponse =
  | { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number;
      instructions: string; input: string; bytes: number; maxPence: number; approval: string }
  | { status: "generated"; scenario: CustomScenario; pence: number }
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" |
      "uncertain" | "withheld" | "invalidScenario" }
export type GenerateScenario = (request: GeneratorRequest, approval?: string) => Promise<GeneratorResponse>

// Conservative guard rails for a deliberately generic brief. Human review
// is still needed for names, paraphrases and identifying circumstances.
function generic(value: unknown, limit: number): value is string {
  if (typeof value !== "string" || value.length > limit || !value.trim() || value !== value.trim()) return false
  const text = value.normalize("NFKC")
  return /\p{L}/u.test(text) &&
    !/[\p{N}\p{Sc}\p{Cc}\p{Cf}<>@#%{}\[\]\\|/~\x60]|\b(?:www|ltd|plc|llp|llc|inc|gmbh|https?|mailto|ftp)\b|(?:^|\s)(?:ООО|ЗАО|ИП)(?:\s|$)|[\p{L}]\.[\p{L}]{2,}/iu.test(text)
}

export function validDescription(value: unknown): value is string {
  return generic(value, 1600)
}

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key))
}

// Recognise whole words, so "return" cannot match "returns" or "nonreturn".
export function phraseWords(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")
}

function phrases(value: unknown): value is string[] {
  if (!Array.isArray(value) || !value.length || value.length > 3) return false
  for (const phrase of value) {
    if (!generic(phrase, 64) || phrase.length < 3 || !/^[a-z]+(?:[ -][a-z]+)*$/i.test(phrase) ||
        /\b(?:unless|except|not|never|without|may|might|could|no)\b/i.test(phrase)) return false
  }
  return new Set(value.map(phraseWords)).size === value.length
}

export function parseCustomScenario(value: unknown): CustomScenario | null {
  if (!fields(value, ["title", "event", "risk", "wording", "triggers", "criteria"])) return null
  const { title, event, risk, wording, triggers, criteria } = value
  if (!generic(title, 90) || !generic(event, 300) || !generic(risk, 500) || !generic(wording, 900) ||
    !phrases(triggers) || !Array.isArray(criteria) || !criteria.length || criteria.length > criterionKeys.length) return null
  const tests: CustomScenario["criteria"] = []
  const seen = new Set<string>()
  for (const item of criteria) {
    if (!fields(item, ["question", "phrases"]) || !generic(item.question, 200) || !phrases(item.phrases)) return null
    for (const phrase of item.phrases) {
      const words = phraseWords(phrase)
      if (seen.has(words) || triggers.some(trigger => (" " + phraseWords(trigger) + " ").includes(" " + words + " "))) return null
      seen.add(words)
    }
    tests.push({ question: item.question, phrases: [...item.phrases] })
  }
  return { title, event, risk, wording, triggers: [...triggers], criteria: tests }
}

export function parseGeneratedScenario(text: string, description: string): CustomScenario | null {
  if (typeof text !== "string" || text.length > 12000) return null
  try {
    const scenario = parseCustomScenario(JSON.parse(text))
    // Count keys before JSON.parse discards duplicate fields.
    if (!scenario || text.replace(/"(?:[^"\\]|\\.)*"/gu, "").split(":").length - 1 !== 6 + 2 * scenario.criteria.length) return null
    const words = phraseWords(description).split(" ")
    const fields = [scenario.title, scenario.event, scenario.risk, scenario.wording, ...scenario.triggers,
      ...scenario.criteria.flatMap(item => [item.question, ...item.phrases])].map(phraseWords)
    if (fields.includes(words.join(" "))) return null
    for (let i = 0; i + 5 <= words.length; i++) {
      const fragment = " " + words.slice(i, i + 5).join(" ") + " "
      if (fields.some(field => (" " + field + " ").includes(fragment))) return null
    }
    return scenario
  } catch {
    return null
  }
}
