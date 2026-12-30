// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs"
import { openAiModels, type OpenAiModel } from "../lib/model-chat.ts"

const endpoint = "https://api.openai.com/v1"
export const outputLimit = 2048
export const inputByteLimit = 128 * 1024
export const retentionDays = 30

export function openAiKey() {
  const value = process.env.CROSSCLAUSE_OPENAI_API_KEY?.trim()
  if (value) return value
  try {
    return readFileSync("/run/secrets/CROSSCLAUSE_OPENAI_API_KEY", "utf8").trim() || null
  } catch {
    return null
  }
}

export function conversionRate() {
  const value = process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD
  return value && /^[1-9]\d{0,2}$/.test(value) ? Number(value) : null
}

// Standard short-context text pricing. Use the higher cache-write rate for every input
// token so cache hits cannot inflate the available budget. See the dated hosting guide.
export function estimatedPence(model: OpenAiModel, rate: number, input: number, output: number) {
  const [writeTenths, outputTenths] = model === "gpt-6.3-astra" ? [100, 400] : [25, 100]
  return Math.ceil((input * writeTenths + output * outputTenths) * rate / 10_000_000)
}

async function request(key: string, path: string, body?: string) {
  const response = await fetch(endpoint + path, {
    method: body ? "POST" : "GET", body, redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(body ? 90_000 : 8_000),
    headers: { authorization: "Bearer " + key, "content-type": "application/json" },
  })
  if (!response.ok || !response.body) return null
  const reader = response.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0
  let text = ""
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 512 * 1024) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}

export async function checkOpenAiModel(model: OpenAiModel) {
  const key = openAiKey()
  if (!key || !openAiModels.includes(model)) return false
  const result = await request(key, "/models/" + model).catch(() => null)
  return result?.id === model && result.object === "model"
}

export async function requestOpenAiAnswer(key: string, body: string, model: OpenAiModel) {
  const response = await request(key, "/responses", body).catch(() => null)
  if (response?.model !== model || response.status !== "completed" || !Array.isArray(response.output) ||
      (response.service_tier !== undefined && response.service_tier !== "default")) return null
  const inputTokens = response.usage?.input_tokens
  const outputTokens = response.usage?.output_tokens
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 1 || inputTokens > Buffer.byteLength(body) + 512 ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 1 || outputTokens > outputLimit) return null
  const parts: string[] = []
  for (const item of response.output) {
    if (item?.type === "reasoning") continue
    if (item?.type !== "message" || item.role !== "assistant" || !Array.isArray(item.content)) return null
    for (const part of item.content) {
      if (part?.type !== "output_text" || typeof part.text !== "string") return null
      parts.push(part.text)
    }
  }
  const text = parts.join("\n").trim()
  return text && !text.includes(key) ? { text, inputTokens, outputTokens } : null
}
