// SPDX-License-Identifier: AGPL-3.0-only
const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.hostname === "example.test") throw Error("Unexpected transfer")
  if (url.hostname !== "api.openai.com") return original(input, init)
  if (url.pathname !== "/v1/responses" || request.headers.get("authorization") !== "Bearer synthetic-model-key") {
    return new Response(null, { status: 403 })
  }
  const { model, input: content } = await request.json()
  const { question, agreement } = JSON.parse(content)
  const included = question === "What is promised?" && agreement?.includes("Dispatch in five days.") && !content.includes("Payment on acceptance.")
  const omitted = content === JSON.stringify({ question: "New topic" })
  if (!included && !omitted) return new Response(null, { status: 422 })
  return Response.json({
    model, status: "completed", usage: { input_tokens: 75, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: included ? "Private reply about dispatch." : "Only the new question arrived." }] }],
  })
}
