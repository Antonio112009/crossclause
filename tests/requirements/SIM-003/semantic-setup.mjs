// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { journal, terms } from "./semantic-fixture.mjs"

export const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
export const button = (root, name) => root.getByRole("button", { name, exact: true })
const order = ["acceptance", "payment", "services"]

export async function withAgreement(purposes, run) {
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
    const blocked = []
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin === origin) return route.continue()
      blocked.push("external browser request")
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
    const home = page.url()
    await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
    await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
    const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
      projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, "Private studio"))
    assert(await createContract(pool, scope, "Hosting agreement"))
    const address = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
    const id = randomUUID()
    assert.equal((await manageCompanyExperience(pool, scope, { action: "activate", version: 0, id,
      spec: { topic: "acceptance", scope: "all", safeguards: ["deadline"] } })).status, "ready")
    const clauses = Object.fromEntries(order.map((key, i) => [key, {
      type: "doc", attrs: { title: ["Acceptance", "Fees", "Hosted services"][i] },
      content: [{ type: "paragraph", content: [{ type: "text", text: terms[i] }] }],
    }]))
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).revision, 2)
    const note = "Private board discussion"
    assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: note }))
    const policy = { enabled: true, provider: "openai", purposes, fields: ["question", "document"],
      projectIds: [scope.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
    assert(await saveAiPolicy(pool, scope, 0, policy))

    async function preview(panel) {
      await panel.locator("[data-semantic-preview]").click()
      const outbound = panel.locator("[data-semantic-request]")
      await outbound.waitFor()
      assert.match(await outbound.innerText(), /£\d+\.\d{2}/)
      await outbound.locator("summary").click()
      const [instructions, input] = await outbound.locator("pre").allTextContents()
      const parsed = JSON.parse(input)
      assert.deepEqual(parsed.clauses.map(item => item.text), terms)
      for (const secret of [scope.projectId, scope.contractId, id, note]) assert(!input.includes(secret))
      await outbound.locator("summary").click()
      return { instructions, input }
    }

    await run({ page, home, order, context, scope, pool, address, preview })
    assert.deepEqual(blocked, [])
  } finally {
    await Promise.all([browser.close(), pool.end()])
  }
}
