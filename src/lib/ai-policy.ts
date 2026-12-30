// SPDX-License-Identifier: AGPL-3.0-only
import { depthFor, modelFor, openAiModels, reasoningDepths, type ModelChoice, type ReasoningDepth } from "./model-chat.ts"

export const aiProviders = ["ollama", "openai", "anthropic", "gemini", "openrouter", "compatible"] as const
export const aiPurposes = ["chat", "drafting", "review", "translation"] as const
export const aiFields = ["question", "clause", "document", "history", "negotiation", "deal"] as const

export type AiProvider = typeof aiProviders[number]
export type AiPurpose = typeof aiPurposes[number]
export type AiField = typeof aiFields[number]
export type AiRoutes = {
  defaultModel: string
  overrides: Partial<Record<AiPurpose, string>>
  choices?: string[]
  defaultDepth?: ReasoningDepth
  depths?: Partial<Record<AiPurpose, ReasoningDepth>>
}
export const defaultAiRoutes: AiRoutes = {
  defaultModel: "gpt-6.2-sol",
  overrides: { review: "gpt-6.3-astra" },
}

export type AiPolicy = {
  enabled: boolean
  provider: AiProvider
  routes?: AiRoutes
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

const routeKeys = new Set(["defaultModel", "overrides", "choices", "defaultDepth", "depths"])
const compatible = /^compatible-[a-f0-9]{64}$/

function modelId(value: unknown): value is string {
  return choice(value, openAiModels) || (typeof value === "string" && compatible.test(value))
}

function depth(value: unknown): value is ReasoningDepth {
  return choice(value, reasoningDepths)
}

function taskSettings<T>(value: unknown, valid: (entry: unknown) => entry is T) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const settings: Partial<Record<AiPurpose, T>> = {}
  for (const [task, entry] of Object.entries(value)) {
    if (!choice(task, aiPurposes) || !valid(entry)) return null
    settings[task] = entry
  }
  return settings
}

export function parseAiRoutes(value: unknown): AiRoutes | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !routeKeys.has(key))) return null
  const input = value as Record<string, unknown>
  const overrides = taskSettings(input.overrides, modelId)
  if (!modelId(input.defaultModel) || !overrides) return null
  const routes: AiRoutes = { defaultModel: input.defaultModel, overrides }
  if (Object.hasOwn(input, "choices")) {
    const selected = input.choices
    if (!Array.isArray(selected) || selected.length > 26 || new Set(selected).size !== selected.length || !selected.every(modelId)) return null
    routes.choices = [...selected]
  }
  // A task setting alone must never authorise a connection to a different destination.
  for (const id of [routes.defaultModel, ...Object.values(overrides)]) {
    if (compatible.test(id) && !routes.choices?.includes(id)) return null
  }
  if (Object.hasOwn(input, "defaultDepth")) {
    if (!depth(input.defaultDepth)) return null
    routes.defaultDepth = input.defaultDepth
  }
  if (Object.hasOwn(input, "depths")) {
    const depths = taskSettings(input.depths, depth)
    if (!depths) return null
    routes.depths = depths
  }
  return routes
}

function routeModels(routes: AiRoutes) {
  return [routes.defaultModel, ...Object.values(routes.overrides), ...(routes.choices ?? [])]
}

// Check the live catalogue when saving. Older decisions must remain readable after a connection changes.
export function supportedAiRoutes(policy: AiPolicy, catalogue: ModelChoice[]) {
  const { routes } = policy
  if (!routes) return policy.provider !== "compatible" || !catalogue.some(model => compatible.test(model.id))
  const available = new Map(catalogue.map(model => [model.id, model]))
  return routeModels(routes).every(id => available.has(id)) && policy.purposes.every(task =>
    depthFor(task, routes) === "auto" || available.get(modelFor(task, routes))?.reasoning === true)
}

export function parseAiPolicy(value: unknown): AiPolicy | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const off = disabledAiPolicy()
  if (Object.keys(value).some(key => key !== "routes" && !Object.hasOwn(off, key))) return null
  const { enabled, provider, purposes, fields, projectIds, retentionDays, maxBytes, monthlyPence, runPence } =
    value as Record<string, unknown>
  if (typeof enabled !== "boolean" || !choice(provider, aiProviders) ||
      !choices(purposes, aiPurposes) || !choices(fields, aiFields) || !Array.isArray(projectIds) ||
      !projectIds.every(id => typeof id === "string" && uuid.test(id)) ||
      !integer(maxBytes, 1, 1_048_576) || !integer(retentionDays, 0, 365) ||
      !integer(monthlyPence, 0, maxPence) || !integer(runPence, 0, monthlyPence)) return null
  const routes = Object.hasOwn(value, "routes") ? parseAiRoutes((value as Record<string, unknown>).routes) : undefined
  if (routes === null || (routes && (!enabled || (provider !== "openai" && provider !== "compatible")))) return null
  if (routes && provider === "compatible" && routeModels(routes).some(id => !compatible.test(id))) return null
  if (!enabled) return provider === off.provider && !fields.length && !projectIds.length && !purposes.length &&
    maxBytes === off.maxBytes && !retentionDays && !monthlyPence && !runPence ? off : null
  const ids = projectIds.map(id => id.toLowerCase())
  if (!ids.length || new Set(ids).size !== ids.length || !purposes.length || !fields.includes("question")) return null
  return { enabled, provider, purposes, fields, projectIds: ids, retentionDays, maxBytes, monthlyPence, runPence,
    ...(routes && { routes }) }
}
