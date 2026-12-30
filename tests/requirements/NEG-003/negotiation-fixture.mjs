// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"
import { advice } from "../NEG-002/advice.mjs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".negotiation"
export const findings = [
  { ...advice[0], purpose: "Сохранить короткий срок оплаты.", rationale: "Клиенту может требоваться больше времени на согласование.",
    ourRisk: "Поставщику придётся финансировать работы на месяц дольше.",
    theirRisk: "При увеличении отсрочки поставщик может пересмотреть цену." },
  { ...advice[1], purpose: "Ограничить размер возможных требований.", rationale: "Возможно, клиент хочет возместить убытки сверх стоимости работ.",
    ourRisk: "В полученном тексте нет согласованного предела ответственности.",
    theirRisk: "Неопределённость может задержать начало работ." },
]

if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    if (request.method !== "POST" || request.url !== "https://api.openai.com/v1/responses" ||
        request.headers.get("authorization") !== "Bearer synthetic-return-key") return new Response(null, { status: 403 })
    const payload = await request.json()
    appendFileSync(journal, JSON.stringify(payload) + "\n")
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 490, output_tokens: 196 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
  }
}
