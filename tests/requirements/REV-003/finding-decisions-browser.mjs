// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityAssignment, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { linkSnapshotSchedule, readSnapshotScheduleRegister, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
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

async function assignment(page, assignee) {
  const finding = card(page)
  await finding.getByText("Assign responsibility", { exact: true }).click()
  const select = finding.getByLabel("Finding assignee", { exact: true })
  await select.selectOption(assignee)
  return button(finding, "Save assignment")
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
  await card(reviewer).getByText(/^Confirmed · Fixture reviewer/).waitFor()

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
  const editorId = colleagues.find(member => member.email === "editor@example.test")?.id
  const readerId = colleagues.find(member => member.email === "reader@example.test")?.id
  assert(editorId && readerId)
  const reviewerScope = { ...scope, actorId }
  const assignmentInput = { id: randomUUID(), snapshotId: snapshot.id, finding: finding.id, replaces: null, assigneeId: editorId }
  assert.equal(await recordIntegrityAssignment(pool, { ...scope, actorId: editorId }, assignmentInput), "unavailable")
  assert.equal(await recordIntegrityAssignment(pool, { ...scope, actorId: readerId }, assignmentInput), "unavailable")
  assert.equal(await recordIntegrityAssignment(pool, scope, { ...assignmentInput, assigneeId: readerId }), "unavailable")
  assert.equal(await recordIntegrityAssignment(pool, scope, { ...assignmentInput, finding: "missing-finding" }), "unavailable")

  await reviewer.goto(report + "&rules=2")
  await (await assignment(reviewer, actorId)).click()
  await card(reviewer).getByText("Assigned to Fixture reviewer", { exact: true }).waitFor()
  assert.equal((await readSnapshotIntegrity(pool, scope, alias.id, { rulesVersion: 2 })).assignments.get(finding.id)[0].assigneeId, actorId)
  assert.equal((await readSnapshotIntegrity(pool, scope, snapshot.id)).assignments.size, 0)
  const oldDownload = await editor.request.get(contract + "/checks/report?snapshot=" + snapshot.id + "&rules=2")
  assert.equal(oldDownload.status(), 200)
  assert((await oldDownload.text()).includes("Assigned to Fixture reviewer"))
  const responsibility = reviewer.getByLabel("Responsibility", { exact: true })
  await responsibility.selectOption("mine")
  await button(reviewer, "Filter findings").click()
  await reviewer.waitForURL(url => url.searchParams.get("responsibility") === "mine" && url.searchParams.get("rules") === "2")
  await card(reviewer).getByText("Assigned to Fixture reviewer", { exact: true }).waitFor()
  await reviewer.goto(report + "&responsibility=mine")
  await reviewer.getByText("No findings match these filters.", { exact: true }).waitFor()

  await owner.goto(report)
  const staleAssignment = await assignment(owner, actorId)
  await reviewer.goto(report)
  await (await assignment(reviewer, editorId)).click()
  await card(reviewer).getByText("Assigned to Fixture editor", { exact: true }).waitFor()
  await reviewer.goto(report + "&responsibility=assigned")
  await card(reviewer).getByText("Assigned to Fixture editor", { exact: true }).waitFor()
  await reviewer.goto(report + "&responsibility=mine")
  await reviewer.getByText("No findings match these filters.", { exact: true }).waitFor()
  await staleAssignment.click()
  await card(owner).getByRole("alert").getByText(/The assignment changed/).waitFor()
  const [recordedAssignment] = (await readSnapshotIntegrity(pool, scope, alias.id)).assignments.get(finding.id)
  assert.equal(recordedAssignment.assigneeId, editorId)
  assert.equal(recordedAssignment.author, "Fixture reviewer")
  const assignmentRetry = { ...assignmentInput, id: recordedAssignment.id, snapshotId: alias.id }
  assert.equal(await recordIntegrityAssignment(pool, reviewerScope, assignmentRetry), "saved")
  assert.equal((await readSnapshotIntegrity(pool, scope, snapshot.id)).assignments.get(finding.id).length, 1)
  await assert.rejects(pool.query("DELETE FROM crossclause.integrity_finding_assignment"), { code: "42501" })

  await owner.goto(contract + "/checks?snapshot=" + alias.id)
  await card(owner).getByText("Assigned to Fixture editor", { exact: true }).waitFor()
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
  assert(markdown.includes("Assigned to Fixture editor · Fixture reviewer"))
  assert.equal(await readSnapshotIntegrity(pool, { ...scope, actorId: readerId }, snapshot.id), null)
  assert.equal(await recordIntegrityDecision(pool, { ...scope, actorId: readerId }, retry), "unavailable")

  await editor.goto(report)
  await card(editor).getByText(reopenReason, { exact: true }).waitFor()
  assert.equal(await editor.getByText("Change decision", { exact: true }).count(), 0)
  await card(editor).getByText("Assigned to Fixture editor", { exact: true }).waitFor()
  await editor.goto(report + "&decision=open&responsibility=mine")
  await card(editor).getByText("Assigned to Fixture editor", { exact: true }).waitFor()
  assert.equal(await editor.getByText("Assign responsibility", { exact: true }).count(), 0)
  await owner.goto(report)
  const earlierReason = "The introduction remains open while the parties confirm the commercial details."
  await (await draft(owner, "Change decision", "risk-accepted", earlierReason)).click()
  await card(owner).getByText(earlierReason, { exact: true }).waitFor()

  const unrelated = `clause-${randomUUID()}`
  original.draft.order.push(unrelated)
  original.draft.clauses[unrelated] = { type: "doc", attrs: { title: "Separate delivery note" },
    content: [{ type: "paragraph", content: [{ type: "text", text: "Delivery staff will work remotely." }] }] }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original.draft })).status, "saved")
  const later = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Later revision" })
  assert(later)
  const laterReport = contract + "/checks?snapshot=" + later.id
  await reviewer.goto(laterReport)
  const prior = card(reviewer).getByText("Earlier decision on unchanged evidence", { exact: true })
  await prior.click()
  await card(reviewer).getByText(earlierReason, { exact: true }).waitFor()
  assert.equal(new URL(await card(reviewer).getByRole("link", { name: "Revision 1", exact: true }).getAttribute("href"), origin).href,
    report + "#finding-" + finding.id)
  const undecided = await readSnapshotIntegrity(pool, scope, later.id)
  assert.equal(undecided.decisions.size, 0)
  assert.equal(undecided.assignments.size, 0)
  assert.deepEqual(undecided.previous.map(({ finding, outcome, revision }) => ({ finding, outcome, revision })), [
    { finding: finding.id, outcome: "risk-accepted", revision: 1 },
  ])
  const nextMarkdown = await editor.request.get(contract + "/checks/report?snapshot=" + later.id)
  assert.equal(nextMarkdown.status(), 200)
  const nextText = await nextMarkdown.text()
  assert(nextText.includes("## Earlier decisions on unchanged findings") && nextText.includes(earlierReason))
  assert(nextText.includes("No decisions have been recorded for this revision and rule version."))

  const scheduleScope = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, scheduleScope, "Separate schedule for same source revision"))
  const schedule = await nameContractSnapshot(pool, scheduleScope, { id: randomUUID(), revision: 1, name: "Schedule" })
  assert(schedule)
  const scheduleSource = { ...scope, snapshotId: alias.id }
  assert(await linkSnapshotSchedule(pool, scheduleSource, randomUUID(), `${scheduleScope.contractId}:${schedule.id}`))
  assert.deepEqual((await readSnapshotIntegrity(pool, scope, later.id)).previous, [])
  const register = await readSnapshotScheduleRegister(pool, scheduleSource)
  assert(await unlinkSnapshotSchedule(pool, scheduleSource, register.links[0].linkId))
  await reviewer.reload()
  await prior.waitFor()
  const renewedReason = "The reviewer accepted the structural gap again on the current wording."
  await (await draft(reviewer, "Record decision", "risk-accepted", renewedReason)).click()
  await card(reviewer).getByText("Change decision", { exact: true }).waitFor()
  await card(reviewer).getByText(renewedReason, { exact: true }).waitFor()
  await prior.waitFor({ state: "hidden" })

  original.draft.clauses[original.draft.order[0]].attrs.title = "Renamed introduction"
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: original.draft })).status, "saved")
  const changed = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Changed evidence" })
  assert(changed)
  const changedReport = await readSnapshotIntegrity(pool, scope, changed.id)
  assert.equal(changedReport.decisions.size, 0)
  assert.deepEqual(changedReport.previous, [])
  await owner.goto(project + "/people")
  await button(owner, "Remove access for Fixture editor").click()
  await button(owner, "Remove access for Fixture editor").waitFor({ state: "hidden" })
  assert.equal(await recordIntegrityAssignment(pool, reviewerScope, assignmentRetry), "saved")
  await owner.goto(report)
  await card(owner).getByText("Assigned to Fixture editor", { exact: true }).waitFor()
  await (await assignment(owner, { label: "Unassigned" })).click()
  await card(owner).locator(".organisation-title > p").getByText("Unassigned", { exact: true }).waitFor()
  await card(owner).getByText("Assignment history", { exact: true }).click()
  await card(owner).getByText(/Assigned to Fixture editor · Fixture reviewer/).waitFor()
  await card(owner).getByText(/Assignment cleared · Browser Owner/).waitFor()
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await owner.goto(report + "&responsibility=assigned")
  await owner.getByText("No findings match these filters.", { exact: true }).waitFor()
  await owner.goto(report + "&responsibility=unassigned")
  await card(owner).getByText(earlierReason, { exact: true }).waitFor()
  assert.equal(await owner.getByLabel("Responsibility", { exact: true }).inputValue(), "unassigned")
  assert.equal(await owner.getByText("Change decision", { exact: true }).count(), 0)
  assert.equal(await owner.getByText("Assign responsibility", { exact: true }).count(), 0)
  await card(owner).getByText("Assignment history", { exact: true }).click()
  await card(owner).getByText(/Assigned to Fixture editor · Fixture reviewer/).waitFor()
  assert.equal(await recordIntegrityAssignment(pool, scope, { ...assignmentInput, id: randomUUID() }), "unavailable")
  assert.equal(await recordIntegrityDecision(pool, scope, { ...retry, id: randomUUID() }), "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
