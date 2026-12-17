// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const coverage = page => page.getByRole("region", { name: "Coverage", exact: true })
const findings = page => page.getByRole("region", { name: "Findings", exact: true })
const check = (page, name) => page.getByRole("link", { name: `Check integrity of snapshot ${name}`, exact: true })

async function openReport(page, contract, revision, name) {
  await page.goto(contract + "/versions")
  await page.getByLabel(`Snapshot name for revision ${revision}`, { exact: true }).fill(name)
  await button(page, "Save snapshot").click()
  await check(page, name).click()
  await page.getByRole("heading", { name: "Integrity check", exact: true }).waitFor()
  await page.getByText(`Synthetic integrity agreement · ${name} · Revision ${revision} · Rules version 2`, { exact: true }).waitFor()
  return page.url()
}

const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const owner = await browser.newPage({ viewport: { width: 375, height: 812 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Integrity fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Integrity fixture project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })

  await owner.goto(project)
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic integrity agreement")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const valid = readDraft(null)
  const incomplete = structuredClone(removeClause(valid, "definitions"))
  incomplete.clauses.payment.content = [{ type: "paragraph" }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: incomplete })).status, "saved")
  const report = await openReport(owner, contract, 2, "Needs clarification")
  await coverage(owner).getByText("5 clauses checked for empty bodies and unresolved internal references.", { exact: true }).waitFor()
  await coverage(owner).getByText(/Coverage gaps include schedule contents/).waitFor()
  await coverage(owner).getByText("Starter structure is unavailable for this snapshot.", { exact: true }).waitFor()
  const broken = findings(owner).getByRole("listitem").filter({ hasText: "1 unresolved internal reference" })
  const empty = findings(owner).getByRole("listitem").filter({ hasText: "Empty clause" })
  await broken.getByText("2. Delivery and acceptance", { exact: true }).waitFor()
  await empty.getByText("3. Fees and payment", { exact: true }).waitFor()
  assert.equal(await findings(owner).getByRole("listitem").count(), 2)
  assert.equal((await reader.request.get(report)).status(), 404)
  await reader.goto(contract + "/versions")
  assert.equal(await check(reader, "Needs clarification").count(), 0)

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: valid })).status, "saved")
  await openReport(owner, contract, 3, "Resolved terms")
  await coverage(owner).getByText(/^6 clauses checked/).waitFor()
  await findings(owner).getByText("All checked clauses contain content and all internal references resolve.", { exact: true }).waitFor()
  await owner.goto(report)
  assert.equal(await findings(owner).getByRole("listitem").count(), 2)
  await broken.getByRole("link", { name: "Open 2. Delivery and acceptance in revision 2", exact: true }).click()
  await owner.waitForURL(contract + "?revision=2&clause=acceptance")
  await owner.getByTestId("canvas").getByRole("button", { name: "Unresolved reference", exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
