// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  const link = (root, name) => root.getByRole("link", { name, exact: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Fixed comparison project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Fixed comparison project" }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic version comparison")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const versions = contract + "/versions"
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const original = readDraft(null)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Initial terms" })
  assert(snapshot)
  const moved = { ...original, order: ["termination", ...original.order.filter(id => id !== "termination")] }
  const second = await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: moved })
  assert.equal(second.status, "saved")
  const edited = structuredClone(moved)
  edited.clauses.payment.content[0].content[0].text = "Changed payment in revision four."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: edited })).status, "saved")

  await page.goto(versions)
  await link(page, "Compare snapshot Initial terms").click()
  await page.getByRole("heading", { name: "Revision 2 compared with 4" }).waitFor()
  const comparison = page.locator(".snapshot-comparison")
  await comparison.getByText("Changed payment in revision four.", { exact: false }).waitFor()
  await comparison.getByLabel("Compare against").selectOption("3")
  await button(comparison, "Compare revisions").click()
  await page.waitForURL(url => url.searchParams.get("compare") === "2" && url.searchParams.get("against") === "3")
  await comparison.getByRole("heading", { name: "Revision 2 compared with 3" }).waitFor()
  const movement = comparison.locator("summary")
  assert.equal(await movement.count(), 1)
  assert.match(await movement.innerText(), /Term and termination.*Moved/)
  assert.equal(await comparison.getByText("Changed payment in revision four.", { exact: false }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 4)
  assert.deepEqual((await readContract(pool, scope, 3)).draft, moved)

  const before = (await listContractRevisions(pool, scope)).revisions
  await page.goto(versions)
  const named = page.locator(".snapshot-version").filter({ hasText: "Initial terms" })
  await button(named, "Restore Initial terms as a new revision").click()
  await page.waitForURL(contract)
  await page.goto(versions)
  await page.getByText("Restored from revision 2", { exact: true }).waitFor()
  const after = await listContractRevisions(pool, scope)
  assert.equal(after.revisions[0].revision, 5)
  assert.equal(after.revisions[0].restoredFrom, 2)
  assert.equal(after.revisions[0].authorId, scope.actorId)
  assert.deepEqual(after.revisions.slice(1), before)
  assert.deepEqual((await readContract(pool, scope)).draft, original)
  assert.deepEqual((await readContract(pool, scope, 4)).draft, edited)
  assert.equal((await page.request.get(versions + "?compare=2&against=9876")).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
