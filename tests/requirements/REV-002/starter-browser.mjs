// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { removeClause, targetTitle } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Starter integrity project")
  await page.getByRole("button", { name: "Create project", exact: true }).click()
  await page.getByRole("heading", { name: "Starter integrity project" }).waitFor()
  const [, , organisationId, , projectId] = new URL(page.url()).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const created = await createContract(pool, scope, "Synthetic starter coverage", { id: "sow", version: 1 })
  assert(created)
  const { draft } = await readContract(pool, scope)
  const missing = draft.order.find(id => targetTitle(id, draft.clauses) === "Fees and payment")
  const renamed = draft.order.find(id => targetTitle(id, draft.clauses) === "Scope and deliverables")
  assert(missing && renamed)
  const changed = removeClause(draft, missing)
  for (const id of changed.order) changed.clauses[id].content = [
    { type: "paragraph", content: [{ type: "text", text: "Synthetic clause wording." }] },
  ]
  changed.clauses[renamed].attrs = { title: "Work covered by this order", originalTitle: "Scope and deliverables" }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: changed })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Section coverage" })
  assert(snapshot)
  const checks = `${page.url()}/contracts/${scope.contractId}/checks`
  await page.goto(checks + "?snapshot=" + snapshot.id)
  const coverage = page.getByRole("region", { name: "Coverage" })
  const findings = page.getByRole("region", { name: "Findings" })
  await coverage.getByText("Starter structure · Statement of Work (SOW) · Version 1").waitFor()
  await findings.getByRole("listitem").getByText("Missing starter section", { exact: true }).waitFor()
  await findings.getByText("Fees and payment", { exact: true }).waitFor()
  assert.equal(await findings.getByRole("listitem").count(), 1)
  assert.equal(await findings.getByText("Scope and deliverables", { exact: true }).count(), 0)
  const link = findings.getByRole("link", { name: "Open revision 2 for missing section Fees and payment", exact: true })
  assert.match(await link.getAttribute("href"), /\?revision=2$/)

  const report = await page.request.get(checks + "/report?snapshot=" + snapshot.id)
  assert.equal(report.status(), 200)
  const markdown = await report.text()
  assert(markdown.includes("Starter structure: Statement of Work \\(SOW\\) · Version 1"))
  assert(markdown.includes("Missing starter section · Fees and payment"))
  assert(!markdown.includes("Missing starter section · Scope and deliverables"))
  assert.equal((await readContract(pool, scope)).revision, 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
