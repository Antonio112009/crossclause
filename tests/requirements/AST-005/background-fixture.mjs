// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { journal } from "../REV-004/agreement-review-fixture.mjs"

// The review fixture journals synthetic calls and blocks all other external
// requests. Hold each response until the browser scenario releases it.
export const gate = n => journal + ".release-" + n
if (process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_ORIGIN === process.env.CROSSCLAUSE_URL) {
  const synthetic = globalThis.fetch
  let count = 0
  globalThis.fetch = async (input, init) => {
    const response = await synthetic(input, init)
    const url = input instanceof Request ? input.url : String(input)
    if (url !== "https://api.openai.com/v1/responses" || !response.ok) return response
    const n = ++count
    const release = gate(n)
    const deadline = Date.now() + 30_000
    while (!existsSync(release)) {
      if (Date.now() >= deadline) throw Error("Background browser did not release the synthetic reply")
      await delay(50)
    }
    if (n === 1) return response
    // A two-step plan without an intervening decision isolates manual controls.
    const body = await response.json()
    body.output[0].content[0].text = JSON.stringify({ summary: "No further issue reported.", findings: [] })
    return Response.json(body)
  }
}
