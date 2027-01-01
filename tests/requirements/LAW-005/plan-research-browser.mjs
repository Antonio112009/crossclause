// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { changeContractReviewDates, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { assessment, caseUrl, journal, question, summary } from "./research-fixture.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const external = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project Juniper"))
  assert(await createContract(pool, scope, "Private agreement", undefined, { code: "EW", customName: null }))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const draft = { order: ["services", "payment"], clauses: {
    services: paragraph("Liability is limited at the supplier's discretion."),
    payment: paragraph("Use the secret invoice code when paying."),
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert.equal((await changeContractReviewDates(pool, scope, { requestId: randomUUID(), base: 2,
    dates: { assessment, execution: "2025-07-01" } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["chat", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "clause"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const contracts = page.url() + "/projects/" + scope.projectId + "/contracts/"
  const single = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, single, "Short agreement", undefined, { code: "EW", customName: null }))
  assert.equal((await saveContract(pool, single, { requestId: randomUUID(), base: 1,
    draft: { order: ["services"], clauses: { services: draft.clauses.services } } })).status, "saved")
  assert.equal((await changeContractReviewDates(pool, single, { requestId: randomUUID(), base: 2,
    dates: { assessment, execution: "2025-07-01" } })).status, "saved")
  await page.goto(contracts + single.contractId + "?clause=services#chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill("Research the law on liability")
  await chat.locator("[data-plan-open]").click()
  const plan = chat.locator("[data-review-plan]")
  await plan.getByText(/Researching the only clause requires permission/).waitFor()
  assert.equal(await plan.locator('[data-plan-step="research"]').count(), 0)
  assert.deepEqual(requests(), [])
  await page.goto(contracts + scope.contractId + "?clause=services#chat")
  await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(question)
  await chat.locator("[data-plan-open]").click()
  await plan.locator('[data-plan-step="integrity"]').check()
  await plan.locator('[data-plan-step="research"]').check()
  await plan.locator("[data-plan-law-clause]").selectOption("services")
  assert.equal(await plan.locator("[data-plan-topic]").inputValue(), "liability")
  for (const site of ["www.legislation.gov.uk", "caselaw.nationalarchives.gov.uk"]) {
    await plan.getByText(site, { exact: true }).waitFor()
  }
  assert.deepEqual(requests(), [])
  await plan.locator("[data-plan-preview]").click()
  const snapshot = plan.locator("[data-research=preview]")
  await snapshot.waitFor()
  assert.equal(await snapshot.locator("[data-statute]").count(), 2)
  assert.equal(await snapshot.locator(`a[href="${caseUrl}"]`).count(), 1)
  assert.equal(requests().length, 3)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 0)
  await plan.locator("[data-plan-run]").click()
  const answer = chat.locator("[data-plan-answer]")
  await answer.waitFor()
  assert.equal(await answer.locator("[data-plan-result]").count(), 2)
  await page.reload()
  const result = answer.locator('[data-plan-result="research"]')
  await result.locator("summary").first().click()
  await result.getByText(summary, { exact: true }).waitFor()
  await result.locator("[data-risk-source=S1]").waitFor()
  await result.getByRole("button", { name: /Review edits/ }).click()
  await result.locator("[data-agent-edit] [data-edit-source=S2]").waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.equal(requests().length, 4)
  assert.equal(requests().at(-1)[0], "POST")
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
