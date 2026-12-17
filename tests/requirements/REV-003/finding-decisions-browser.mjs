// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const card = page => page.getByRole("region", { name: "Findings", exact: true }).getByRole("listitem").filter({
  has: page.getByText("Empty clause", { exact: true }),
})

async function draft(page, action, outcome, reason) {
  const finding = card(page)
  await finding.getByText(action, { exact: true }).click()
  await finding.getByLabel("Decision", { exact: true }).selectOption(outcome)
  await finding.getByLabel("Reason for this decision", { exact: true }).fill(reason)
  return button(finding, "Save decision")
}

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reviewer, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(), contractId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createProject(pool, scope, scope.projectId, "Triage fixture project"))
  assert(await createContract(pool, scope, "Synthetic structural review agreement"))
  const original = await readContract(pool, scope)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Structural review" })
  const alias = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Same saved revision" })
  assert(snapshot && alias)

  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const report = contract + "/checks?snapshot=" + snapshot.id
  const [finding] = (await readSnapshotIntegrity(pool, scope, snapshot.id)).findings
  for (const [page, role] of [[reviewer, "reviewer"], [editor, "editor"], [reader, "reader"]]) {
    const colleague = { email: role + "@example.test", name: "Fixture " + role, role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    if (role !== "reader") await enrolFirstSession(page, { origin, ...colleague })
  }

  await owner.goto(report)
  const stale = await draft(owner, "Record decision", "dismissed", "Stale separate decision.")
  await reviewer.goto(contract + "/versions")
  await reviewer.getByRole("link", { name: "Check integrity of snapshot Structural review", exact: true }).click()
  await reviewer.waitForURL(report)
  const initialReason = "The parties still need to agree the introductory wording."
  await (await draft(reviewer, "Record decision", "confirmed", initialReason)).click()
  await card(reviewer).getByText(initialReason, { exact: true }).waitFor()
  await card(reviewer).getByText(/Fixture reviewer/).waitFor()

  await stale.click()
  await card(owner).getByRole("alert").getByText(/This finding has changed/).waitFor()
  const saved = await readSnapshotIntegrity(pool, scope, alias.id)
  const first = saved.decisions.get(finding.id)[0]
  assert.equal(first.outcome, "confirmed")
  assert.equal(first.reason, initialReason)
  const colleagues = await listProjectAccess(pool, scope)
  const actorId = colleagues.find(member => member.email === "reviewer@example.test")?.id
  assert(actorId)
  const retry = { id: first.id, snapshotId: alias.id, finding: finding.id, replaces: null, outcome: "confirmed", reason: initialReason }
  assert.equal(await recordIntegrityDecision(pool, { ...scope, actorId }, retry), "saved")

  await owner.goto(contract + "/checks?snapshot=" + alias.id)
  await card(owner).getByText(initialReason, { exact: true }).waitFor()
  const reopenReason = "The draft owner requested a second look."
  await (await draft(owner, "Change decision", "reopened", reopenReason)).click()
  await card(owner).getByText(reopenReason, { exact: true }).waitFor()
  await card(owner).getByText("Earlier decisions", { exact: true }).click()
  await card(owner).getByText(initialReason, { exact: true }).waitFor()
  const downloaded = await editor.request.get(contract + "/checks/report?snapshot=" + snapshot.id)
  assert.equal(downloaded.status(), 200)
  const markdown = await downloaded.text()
  assert(markdown.includes(initialReason) && markdown.includes(reopenReason))
  assert(!markdown.includes("Stale separate decision."))
  const readerId = colleagues.find(member => member.email === "reader@example.test")?.id
  assert(readerId)
  assert.equal(await readSnapshotIntegrity(pool, { ...scope, actorId: readerId }, snapshot.id), null)
  assert.equal(await recordIntegrityDecision(pool, { ...scope, actorId: readerId }, retry), "unavailable")

  await editor.goto(report)
  await card(editor).getByText(reopenReason, { exact: true }).waitFor()
  assert.equal(await editor.getByText("Change decision", { exact: true }).count(), 0)
  original.draft.clauses[original.draft.order[0]].attrs.title = "Renamed introduction"
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original.draft })).status, "saved")
  const later = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Later revision" })
  assert(later)
  assert.equal((await readSnapshotIntegrity(pool, scope, later.id)).decisions.size, 0)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await owner.goto(report)
  await card(owner).getByText(reopenReason, { exact: true }).waitFor()
  assert.equal(await owner.getByText("Change decision", { exact: true }).count(), 0)
  assert.equal(await recordIntegrityDecision(pool, scope, { ...retry, id: randomUUID() }), "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
