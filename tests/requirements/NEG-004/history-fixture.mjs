// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"
import { findings as sample } from "../NEG-005/strategy-example.mjs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".strategy"
export const findings = [
  { ...sample[0], risk: "Клиент просит на 15 дней больше установленного лимита.",
    action: "Сошлитесь на ранее согласованные условия оплаты." },
  { ...sample[1], risk: "Наша уступка отложит оплату ещё на две недели.",
    action: "Сохраните срок в 21 день и предложите выставлять счёт раньше." },
  { ...sample[2], risk: "Письмо даёт клиенту дополнительную неделю, хотя лимит не превышен.",
    action: "Сверьте срок в письме со встречным предложением." },
]

if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-strategy-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 490, output_tokens: 196 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
  }
}
