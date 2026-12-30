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

export const updated = [
  "Except where written sign-off is required, deliverables are deemed approved after five working days without objection.",
  "The supplier may invoice on deemed approval or on receipt of the required written sign-off.",
  terms[2],
]

export function responseFor(payload) {
  const ru = payload.instructions.includes("in Russian")
  const result = reading(ru)
  if (payload.instructions.includes("coordinated change set")) {
    result.edits = [
      { clause: "1", original: terms[0], replacement: updated[0],
        reason: ru ? "В общем правиле не видно исключения." : "The default rule obscures the exception.",
        expectedEffect: ru ? "Для хостинга сохраняется особый порядок." : "Keep a separate path for hosted services." },
      { clause: "2", original: terms[1], replacement: updated[1],
        reason: ru ? "Условие оплаты допускает разные толкования." : "The billing trigger is ambiguous.",
        expectedEffect: ru ? "Связать право выставить счёт с обоими способами приёмки." : "Cover both routes to invoicing." },
    ]
  } else if (JSON.parse(payload.input).clauses[0].text === updated[0]) {
    result.summary = "Порядок оплаты уточнён, срок ответа по хостингу остаётся открытым."
    result.findings[0].explanation = "Оба основания для выставления счёта указаны, но подписание акта всё ещё можно отложить."
    result.findings[0].risk = "Без письменного подтверждения хостинга поставщик пока не сможет выставить счёт."
    result.findings[0].evidence[0].effect = "Исключение для письменной приёмки указано прямо."
    result.findings[0].evidence[1].effect = "Момент выставления счёта зависит от способа приёмки."
    result.findings[0].evidence.forEach((item, i) => { item.quote = updated[i] })
  }
  return result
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
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(responseFor(payload)) }] }] })
  }
}
