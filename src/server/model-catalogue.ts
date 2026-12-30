// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { openAiModels, type ModelChoice } from "../lib/model-chat.ts"

type Connection = { choice: ModelChoice; keyRef: string; endpoint: string; compatible: boolean }

function configured(): Connection[] {
  const raw = process.env.CROSSCLAUSE_CHAT_MODELS
  if (!raw || raw.length > 32768) return []
  try {
    const profiles = JSON.parse(raw)
    if (!Array.isArray(profiles) || profiles.length > 24) return []
    const seen = new Set<string>()
    return profiles.map(profile => {
      const { provider, model, keyRef, endpoint, reasoning, inputCents, outputCents, retentionDays } = profile
      const url = new URL(endpoint)
      if (typeof provider !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(provider) ||
          provider.trim() !== provider || provider.toLowerCase() === "openai" ||
          typeof model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$/.test(model) || model === "unknown" ||
          typeof keyRef !== "string" || !/^CROSSCLAUSE_CHAT_KEY_[A-Z0-9_]{1,48}$/.test(keyRef) ||
          url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
          url.href !== endpoint || !url.pathname.endsWith("/chat/completions") || url.hostname === "api.openai.com" ||
          typeof reasoning !== "boolean" || !Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 365 ||
          ![inputCents, outputCents].every(value => Number.isInteger(value) && value >= 0 && value <= 100000) ||
          seen.has(provider + "/" + model)) throw Error("invalid_profile")
      seen.add(provider + "/" + model)
      const details = { provider, model, origin: url.origin, reasoning, retentionDays, inputCents, outputCents }
      const id = "compatible-" + createHash("sha256").update(JSON.stringify([details, endpoint, keyRef])).digest("hex")
      return { choice: { ...details, id }, keyRef, endpoint, compatible: true }
    })
  } catch {
    // Refuse the whole custom catalogue on malformed or ambiguous operator configuration.
    return []
  }
}

function connections(): Connection[] {
  const builtin = openAiModels.map(model => ({
    choice: {
      id: model, model, provider: "OpenAI", origin: "https://api.openai.com", retentionDays: 30, reasoning: true,
      // Conservative cache-write input price and standard output tariff. See the dated hosting guide.
      inputCents: model === "gpt-6.3-astra" ? 1000 : 250, outputCents: model === "gpt-6.3-astra" ? 4000 : 1000,
    },
    keyRef: "CROSSCLAUSE_OPENAI_API_KEY", endpoint: "https://api.openai.com/v1/responses", compatible: false,
  }))
  return [...builtin, ...configured()]
}

export function modelCatalogue() {
  return connections().map(entry => entry.choice)
}

export function modelSecret(keyRef: string) {
  if (keyRef !== "CROSSCLAUSE_OPENAI_API_KEY" && !/^CROSSCLAUSE_CHAT_KEY_[A-Z0-9_]{1,48}$/.test(keyRef)) return null
  const value = process.env[keyRef]?.trim()
  if (value) return value
  try {
    return readFileSync("/run/secrets/" + keyRef, "utf8").trim() || null
  } catch {
    return null
  }
}

export function modelConnection(id: string) {
  const connection = connections().find(entry => entry.choice.id === id)
  const key = connection && modelSecret(connection.keyRef)
  return connection && key ? { ...connection, key } : null
}

export function estimatedPence(choice: ModelChoice, rate: number, input: number, output: number) {
  return Math.ceil((input * choice.inputCents + output * choice.outputCents) * rate / 100_000_000)
}
