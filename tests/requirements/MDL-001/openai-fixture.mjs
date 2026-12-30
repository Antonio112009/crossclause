// SPDX-License-Identifier: AGPL-3.0-only
const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.hostname !== "api.openai.com") return original(input, init)
  if (url.origin !== "https://api.openai.com" || url.search || request.redirect !== "error" ||
      request.headers.get("authorization") !== "Bearer synthetic-model-key") return new Response(null, { status: 401 })
  if (request.method === "GET" && url.pathname.startsWith("/v1/models/")) {
    return Response.json({ id: url.pathname.split("/").at(-1), object: "model" })
  }
  if (request.method !== "POST" || url.pathname !== "/v1/responses") return new Response(null, { status: 400 })
  const payload = await request.json()
  if (payload.reasoning?.effort !== "high" || payload.store !== false || payload.tools?.length || payload.max_output_tokens !== 2048 ||
      payload.model !== "gpt-6.3-astra" || JSON.parse(payload.input).question !== "Check these terms" ||
      !payload.input.includes("Engagement and main agreement") || payload.input.includes("Private position") || payload.input.includes("Milestones")) {
    return new Response(null, { status: 422 })
  }
  return Response.json({
    model: payload.model, status: "completed", usage: { input_tokens: 180, input_tokens_details: { cached_tokens: 40 }, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Synthetic review <b>only</b>" }] }],
  })
}
