// SPDX-License-Identifier: AGPL-3.0-only
const original = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.hostname !== "api.openai.com") return original(input, init)
  if (request.url !== "https://api.openai.com/v1/responses" || request.method !== "POST" ||
      request.headers.get("authorization") !== "Bearer synthetic-agent-key") return new Response(null, { status: 403 })
  const payload = await request.json()
  const data = JSON.parse(payload.input)
  if (data.agreement?.length !== 1 || data.agreement[0].clause !== "1" || !payload.instructions.includes("expectedEffect") ||
      payload.input.includes("invoice") || payload.tools.length || payload.store) return new Response(null, { status: 400 })
  const text = JSON.stringify({
    summary: "Two changes could clarify the delivery terms.",
    edits: [
      { clause: "1", original: "soon after approval", replacement: "within five working days of approval",
        reason: "The current deadline is open to interpretation.", expectedEffect: "Both parties can plan around a fixed delivery window." },
      { clause: "1", original: "by email", replacement: "through the agreed secure portal",
        reason: "Email attachments can exceed mailbox limits.", expectedEffect: "Both parties would need access to the portal." },
    ],
  })
  return Response.json({ model: payload.model, status: "completed", usage: { input_tokens: 650, output_tokens: 160 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
}
