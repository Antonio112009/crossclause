// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  const button = name => page.getByRole("button", { name, exact: true })
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const canvas = page.getByTestId("canvas")
  const snapshot = () => canvas.evaluate(element => {
    const { from, to } = element.querySelector(".tiptap").editor.state.selection
    return { from, to, top: element.scrollTop }
  })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Reference impact project")
  await button("Create project").click()
  await page.getByRole("heading", { name: "Reference impact project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic reference impact agreement")
  await button("Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const url = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(url).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: readDraft(null) })).status, "saved")
  await page.reload()
  await outline.getByRole("button", { name: /Definitions$/ }).click()
  const start = await snapshot()
  const map = inspector.getByRole("region", { name: "Dependency map" })
  await button("Dependency map").click()
  await map.getByRole("button", { name: /Fees and payment.*Via Delivery and acceptance/ }).click()
  await inspector.getByRole("heading", { name: "Fees and payment", exact: true }).waitFor()
  await button("Close inspector").click()
  await map.getByRole("button", { name: /Fees and payment/ }).waitFor()
  assert.deepEqual(await snapshot(), start)
  await button("Dependency map").click()
  await inspector.getByText("Affected clauses (2)", { exact: true }).click()
  const direct = inspector.getByRole("button", { name: /Delivery and acceptance.*Direct reference/ })
  const indirect = inspector.getByRole("button", { name: /Fees and payment.*Via Delivery and acceptance/ })
  await direct.waitFor()
  await indirect.click()
  await inspector.getByRole("heading", { name: "Fees and payment", exact: true }).waitFor()
  assert.deepEqual(await snapshot(), start)
  await button("Close inspector").click()
  await inspector.getByRole("heading", { name: "Definitions", exact: true }).waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-impact-target") === "payment")
  assert.deepEqual(await snapshot(), start)

  await outline.getByRole("button", { name: /Delivery and acceptance$/ }).click()
  await inspector.getByText("Affected clauses (1)", { exact: true }).waitFor()
  await inspector.getByRole("button", { name: /Fees and payment.*Direct reference/ }).waitFor()
  await outline.getByRole("button", { name: /Definitions$/ }).click()
  const beforeRemoval = await snapshot()
  const removal = page.getByRole("dialog", { name: "Review links before removing a clause", exact: true })
  const remove = removal.getByRole("button", { name: "Remove clause", exact: true })
  const cancel = removal.getByRole("button", { name: "Cancel", exact: true })
  await button("Remove selected clause").click()
  await removal.getByRole("listitem").filter({ hasText: /Delivery and acceptance.*Direct reference will remain unresolved/ }).waitFor()
  await removal.getByRole("listitem").filter({ hasText: /Fees and payment.*Via Delivery and acceptance/ }).waitFor()
  await cancel.click()
  await removal.waitFor({ state: "hidden" })
  assert.deepEqual(await snapshot(), beforeRemoval)
  assert.equal(await canvas.getByRole("button", { name: "Unresolved reference", exact: true }).count(), 0)

  await button("Remove selected clause").click()
  await canvas.locator('.tiptap').evaluate(element => {
    const { editor } = element
    editor.commands.insertContentAt(editor.state.selection.from, "Concurrent wording ")
  })
  await remove.click()
  await removal.getByRole("alert").getByText(/The draft changed/).waitFor()
  assert.equal(await remove.isEnabled(), false)
  await cancel.click()
  await button("Remove selected clause").click()
  await remove.click()
  await canvas.getByRole("button", { name: "Unresolved reference", exact: true }).click()
  await inspector.getByText("The linked clause was removed.", { exact: true }).waitFor()
  assert.equal(await inspector.locator(".clause-impact").count(), 0)
  await button("Close inspector").click()
  await button("Undo").click()
  await outline.getByRole("button", { name: /Definitions$/ }).waitFor()
  assert.equal(await canvas.getByRole("button", { name: "Unresolved reference", exact: true }).count(), 0)

  const review = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, review, "Synthetic affected findings agreement"))
  const withFindings = structuredClone(readDraft(null))
  const absentClause = "clause-" + randomUUID()
  const penalty = "clause-" + randomUUID()
  withFindings.order.push(penalty)
  withFindings.clauses[penalty] = { type: "doc", attrs: { title: "Late delivery penalties" }, content: [{
    type: "paragraph", content: [{ type: "text", text: "Calculate late charges under " }, { type: "reference", attrs: { target: "payment" } }],
  }] }
  for (const id of ["services", "acceptance", "payment", penalty]) {
    withFindings.clauses[id].content[0].content.push({ type: "reference", attrs: { target: absentClause } })
  }
  assert.equal((await saveContract(pool, review, { requestId: randomUUID(), base: 1, draft: withFindings })).status, "saved")
  const contractUrl = url.replace(contractId, review.contractId)
  const originalSnapshot = await nameContractSnapshot(pool, review, { id: randomUUID(), revision: 2, name: "Before the definition changed" })
  assert(originalSnapshot)
  const initialReport = await readSnapshotIntegrity(pool, review, originalSnapshot.id)
  const closed = initialReport.findings.find(finding => finding.clause === "payment")
  assert(closed)
  const reason = "Synthetic review closed against the original payment text."
  assert.equal(await recordIntegrityDecision(pool, review, { id: randomUUID(), snapshotId: originalSnapshot.id,
    finding: closed.id, replaces: null, outcome: "dismissed", reason }), "saved")
  await page.goto(contractUrl)
  await button("Check saved revision").click()
  const check = inspector.getByRole("region", { name: "Integrity check", exact: true })
  const directFinding = check.getByRole("listitem").filter({ hasText: "Delivery and acceptance" })
  const indirectFinding = check.getByRole("listitem").filter({ hasText: "Fees and payment" })
  const penaltyFinding = check.getByRole("listitem").filter({ hasText: "Late delivery penalties" })
  const unrelatedFinding = check.getByRole("listitem").filter({ hasText: "Services" })
  const marker = "Recheck after related edit"
  await unrelatedFinding.waitFor()
  assert.equal(await check.getByText(marker, { exact: true }).count(), 0)

  await outline.getByRole("button", { name: /Definitions$/ }).click()
  const wording = "Updated synthetic Business Day definition. "
  await page.keyboard.insertText(wording)
  await check.getByRole("status").getByText("Revision 3 is available to check.", { exact: true }).waitFor()
  await directFinding.getByText(marker, { exact: true }).waitFor()
  await indirectFinding.getByText(marker, { exact: true }).waitFor()
  await penaltyFinding.getByText(marker, { exact: true }).waitFor()
  assert.equal(await unrelatedFinding.getByText(marker, { exact: true }).count(), 0)
  assert.equal(await check.getByText(marker, { exact: true }).count(), 3)

  const original = indirectFinding.getByRole("link", { name: /Fees and payment in revision 2$/ })
  const destination = new URL(await original.getAttribute("href"), origin)
  assert.equal(destination.searchParams.get("clause"), "payment")
  assert.equal(destination.searchParams.get("revision"), "2")
  const originalPage = await context.newPage()
  await originalPage.goto(destination.href)
  await originalPage.getByRole("status").getByText("Revision 2 · Read only", { exact: true }).waitFor()
  assert.equal(await originalPage.getByTestId("canvas").getByText(wording).count(), 0)
  await originalPage.close()

  await button("Run check again").click()
  await check.getByRole("status").getByText(/^Revision 3 · Rules version/).waitFor()
  await indirectFinding.getByRole("link", { name: /Fees and payment in revision 3$/ }).waitFor()
  assert.equal(await check.getByText(marker, { exact: true }).count(), 0)
  const successorSnapshot = await nameContractSnapshot(pool, review, { id: randomUUID(), revision: 3, name: "After the definition changed" })
  assert(successorSnapshot)
  assert.equal((await readSnapshotIntegrity(pool, review, successorSnapshot.id)).decisions.size, 0)
  const originalReport = await readSnapshotIntegrity(pool, review, originalSnapshot.id)
  assert.deepEqual(originalReport.findings.find(finding => finding.id === closed.id), closed)
  assert.equal(originalReport.decisions.get(closed.id)[0].reason, reason)
  await page.goto(`${contractUrl}/checks?snapshot=${originalSnapshot.id}`)
  await page.getByRole("region", { name: "Findings", exact: true }).getByText(reason, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
