// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"
import { advice } from "./advice.mjs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".plan-return"
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    const allowed = request.method === "POST" && request.url === "https://api.openai.com/v1/responses" &&
      request.headers.get("authorization") === "Bearer synthetic-plan-return-key"
    const body = allowed ? await request.json() : null
    appendFileSync(journal, JSON.stringify(body) + "\n")
    if (!allowed) return new Response(null, { status: 403 })
    const text = JSON.stringify({ findings: [advice[0]] })
    return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 450, output_tokens: 200 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
  }
}
