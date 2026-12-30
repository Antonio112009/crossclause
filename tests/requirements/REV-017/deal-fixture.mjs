// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".deal"
export const findings = [
  { source: 1, clause: "1", term: "£9,500 plus VAT", wording: "£12,000 plus VAT", topic: "price", status: "conflict",
    impact: "В проекте цена на 2500 фунтов выше, чем в предложении.",
    action: "Проверьте, согласовал ли клиент повышение цены." },
  { source: 2, clause: null, term: "two training sessions", wording: "", topic: "scope", status: "missing",
    impact: "Клиент просил два занятия, но в проекте я не нашёл такого обязательства.",
    action: "Уточните, входит ли обучение в стоимость, и зафиксируйте ответ." },
  { source: 3, clause: "2", term: "1 March 2027", wording: "30 April 2027", topic: "dates", status: "unclear",
    impact: "В прежнем договоре срок сдачи наступал раньше.",
    action: "Уточните, заменяет ли новый график ранее согласованный срок." },
  { source: 4, clause: "1", term: "within 21 days", wording: "within 45 days", topic: "payment", status: "conflict",
    impact: "Срок оплаты увеличился на 24 дня относительно подтверждённых условий.",
    action: "Верните срок в 21 день или согласуйте отсрочку с клиентом." },
]

if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-deal-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 490, output_tokens: 196 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
  }
}
