// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".semantic"
export const terms = [
  "Deliverables are deemed approved after five working days without objection.",
  "The supplier may invoice only on approval.",
  "For hosted services, written sign-off is always required.",
]

export function reading(ru) {
  const effects = ru ? [
    "Молчание обычно означает согласие.",
    "Без приёмки нельзя выставить счёт.",
    "Для хостинга клиент должен подтвердить приёмку письменно.",
  ] : [
    "Inaction normally counts as approval.",
    "Billing depends on approval.",
    "Hosted work needs written approval.",
  ]
  return {
    summary: ru ? "Для хостинга молчание клиента может задержать оплату." : "Silence may delay payment for hosted work.",
    findings: [{
      criterion: 1, coverage: "partial",
      explanation: ru ? "Общий срок приёмки не решает, когда клиент подпишет акт по хостингу." :
        "The general time limit may not resolve acceptance of hosted work.",
      risk: ru ? "Поставщик может завершить работу и всё ещё ждать права выставить счёт." :
        "The supplier could finish the work and still have to wait to invoice.",
      question: ru ? "Какой срок дадим клиенту на письменный ответ?" : "How long does the client have to respond in writing?",
      evidence: terms.map((quote, i) => ({ clause: String(i + 1), quote, effect: effects[i] })),
    }],
  }
}

// Preload only the transport in fixture processes. No provider requests leave the local server.
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    const { method, url, redirect } = request
    const allowed = method === "POST" && url === "https://api.openai.com/v1/responses" &&
      request.headers.get("authorization") === "Bearer synthetic-semantic-key"
    const payload = allowed ? await request.json() : null
    appendFileSync(journal, JSON.stringify({ method, url, redirect, payload }) + "\n")
    if (!allowed) return new Response(null, { status: 403 })
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 420, output_tokens: 140 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(reading(payload.instructions.includes("in Russian"))) }] }] })
  }
}
