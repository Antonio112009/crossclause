// SPDX-License-Identifier: AGPL-3.0-only
export const aiProviders = ["ollama", "openai", "anthropic", "gemini", "openrouter", "compatible"] as const
export const aiPurposes = ["chat", "drafting", "review", "translation"] as const
export const aiFields = ["question", "clause", "document"] as const

export type AiProvider = typeof aiProviders[number]
export type AiPurpose = typeof aiPurposes[number]
export type AiField = typeof aiFields[number]
export type AiPolicy = {
  enabled: boolean
  provider: AiProvider
  purposes: AiPurpose[]
  projectIds: string[]
  fields: AiField[]
  maxBytes: number
  retentionDays: number
  monthlyPence: number
  runPence: number
}

export function disabledAiPolicy(): AiPolicy {
  return {
    enabled: false, provider: "ollama", purposes: [], projectIds: [], fields: [],
    maxBytes: 16384, retentionDays: 0, monthlyPence: 0, runPence: 0,
  }
}

const maxPence = 100_000_000

export function parsePounds(value: unknown): number | null {
  if (typeof value !== "string") return null
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(value.trim())
  if (!match) return null
  const pence = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
  return pence <= maxPence ? pence : null
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
}

function choice<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && options.some(option => option === value)
}

function choices<T extends string>(value: unknown, options: readonly T[]): value is T[] {
  return Array.isArray(value) && value.length <= options.length && new Set(value).size === value.length &&
    value.every(item => choice(item, options))
}

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i

export function parseAiPolicy(value: unknown): AiPolicy | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const off = disabledAiPolicy()
  if (Object.keys(value).some(key => !Object.hasOwn(off, key))) return null
  const { enabled, provider, purposes, fields, projectIds, retentionDays, maxBytes, monthlyPence, runPence } =
    value as Record<string, unknown>
  if (typeof enabled !== "boolean" || !choice(provider, aiProviders) ||
      !choices(purposes, aiPurposes) || !choices(fields, aiFields) || !Array.isArray(projectIds) ||
      !projectIds.every(id => typeof id === "string" && uuid.test(id)) ||
      !integer(maxBytes, 1, 1_048_576) || !integer(retentionDays, 0, 365) ||
      !integer(monthlyPence, 0, maxPence) || !integer(runPence, 0, monthlyPence)) return null
  if (!enabled) return provider === off.provider && !fields.length && !projectIds.length && !purposes.length &&
    maxBytes === off.maxBytes && !retentionDays && !monthlyPence && !runPence ? off : null
  const ids = projectIds.map(id => id.toLowerCase())
  if (!ids.length || new Set(ids).size !== ids.length || !purposes.length || !fields.includes("question")) return null
  return { enabled, provider, purposes, fields, projectIds: ids, retentionDays, maxBytes, monthlyPence, runPence }
}
