// SPDX-License-Identifier: AGPL-3.0-only
import { modelSecret, type modelConnection } from "./model-catalogue.ts"
import { openAiModels, type OpenAiModel, type ReasoningDepth } from "../lib/model-chat.ts"

const endpoint = "https://api.openai.com/v1"
export const outputLimit = 2048
export const inputByteLimit = 128 * 1024
export const openAiKey = () => modelSecret("CROSSCLAUSE_OPENAI_API_KEY")

export function conversionRate() {
  const value = process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD
  return value && /^[1-9]\d{0,2}$/.test(value) ? Number(value) : null
}

async function request(key: string, url: string, body?: string) {
  const response = await fetch(url, {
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
  const result = await request(key, endpoint + "/models/" + model).catch(() => null)
  return result?.id === model && result.object === "model"
}

export function modelRequestBody(connection: NonNullable<ReturnType<typeof modelConnection>>, instructions: string,
  content: string, depth: ReasoningDepth) {
  const { choice: { model }, compatible } = connection
  return JSON.stringify(compatible ? {
    model, messages: [{ role: "system", content: instructions }, { role: "user", content }],
    store: false, stream: false, max_completion_tokens: outputLimit, ...(depth !== "auto" && { reasoning_effort: depth }),
  } : {
    model, instructions, input: content, store: false, tools: [], max_output_tokens: outputLimit, service_tier: "default",
    ...(depth !== "auto" && { reasoning: { effort: depth } }),
  })
}

export async function requestModelAnswer(connection: NonNullable<ReturnType<typeof modelConnection>>, body: string) {
  const { key, endpoint, compatible, choice } = connection
  const response = await request(key, endpoint, body).catch(() => null)
  if (response?.model !== choice.model ||
      (response.service_tier !== undefined && response.service_tier !== "default")) return null
  const inputTokens = compatible ? response.usage?.prompt_tokens : response.usage?.input_tokens
  const outputTokens = compatible ? response.usage?.completion_tokens : response.usage?.output_tokens
  const cachedTokens = (compatible ? response.usage?.prompt_tokens_details : response.usage?.input_tokens_details)?.cached_tokens ?? null
  if (cachedTokens !== null && (!Number.isSafeInteger(cachedTokens) || cachedTokens < 0 || cachedTokens > inputTokens)) return null
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 1 || inputTokens > Buffer.byteLength(body) + 512 ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 1 || outputTokens > outputLimit) return null
  if (compatible) {
    if (!Array.isArray(response.choices) || response.choices.length !== 1) return null
    const reply = response.choices[0]
    const message = reply?.message
    if (reply?.finish_reason !== "stop" || message?.role !== "assistant" || message.tool_calls?.length ||
        message.function_call || message.refusal || typeof message.content !== "string") return null
    const text = message.content.trim()
    return text && !text.includes("\0") && !text.includes(key) ? { text, inputTokens, outputTokens, cachedTokens } : null
  }
  if (response.status !== "completed" || !Array.isArray(response.output)) return null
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
  return text && !text.includes("\0") && !text.includes(key) ? { text, inputTokens, outputTokens, cachedTokens } : null
}
