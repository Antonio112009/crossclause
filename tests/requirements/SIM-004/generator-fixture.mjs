// SPDX-License-Identifier: AGPL-3.0-only
import { appendFileSync } from "node:fs"

export const journal = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG + ".generator"
export const scenario = {
  title: "Evidence of data handback",
  event: "A supplier returns client data at the end of the engagement.",
  risk: "The parties might disagree about which records were returned.",
  wording: "The client must provide a signed receipt for data handback.",
  triggers: ["data handback"],
  criteria: [{ question: "How is return evidenced?", phrases: ["signed receipt"] }],
}

// Preload only the transport in fixture processes. No provider requests leave the local server.
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    if (new URL(request.url).origin === process.env.CROSSCLAUSE_URL) return original(input, init)
    const { method, url, redirect } = request
    const allowed = method === "POST" && url === "https://api.openai.com/v1/responses" &&
      request.headers.get("authorization") === "Bearer synthetic-generator-key"
    const payload = allowed ? await request.json() : null
    appendFileSync(journal, JSON.stringify({ method, url, redirect, payload }) + "\n")
    if (!allowed) return new Response(null, { status: 403 })
    return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 420, output_tokens: 140 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(scenario) }] }] })
  }
}
