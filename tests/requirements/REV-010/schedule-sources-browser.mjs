// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractDraftingBrief, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listDraftingScheduleEvidence } from "../../../src/server/drafting-schedule-sources.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { linkSnapshotSchedule, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const prompt = "How long does the client have to inspect the work?"
const sources = page => page.getByRole("region", { name: "Inspection period in linked schedules", exact: true })
const differing = "The linked schedules give different values. Confirm which one applies."
const precedence = "What should happen if the agreement and a schedule give different instructions?"
const support = "Who will handle problems found after the work is accepted?"
const related = page => page.getByRole("region", { name: "Related schedule revisions", exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reviewer = await browser.newPage()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Inspection sources project"))
  assert(await createContract(pool, scope, "Delivery agreement"))
  const agreement = await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 1, brief: { paymentTiming: "after-acceptance" },
  })
  assert.equal(agreement.revision, 2)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Negotiated agreement" })
  const alias = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Second agreement snapshot" })
  assert(snapshot && alias)

  async function createSchedule(title, name, label, value) {
    const schedule = { ...scope, contractId: randomUUID() }
    assert(await createContract(pool, schedule, title))
    const { draft } = await readContract(pool, schedule)
    const [clause] = draft.order
    draft.clauses[clause].content[0].content = [
      { type: "text", text: "The inspection window is " },
      { type: "textVariable", attrs: { id: randomUUID(), name: label, value } },
    ]
    assert.equal((await saveContract(pool, schedule, { requestId: randomUUID(), base: 1, draft })).revision, 2)
    const pinned = await nameContractSnapshot(pool, schedule, { id: randomUUID(), revision: 2, name })
    assert(pinned)
    return { schedule, draft, clause, pinned }
  }
  const first = await createSchedule("Services schedule", "Accepted inspection terms", "INSPECTION PERIOD", "Five business days")
  const second = await createSchedule("Testing schedule", "Testing terms", "Inspection period", "Ten business days")
  const unrelated = await createSchedule("Pricing schedule", "Prices", "Inspection contact", "Confidential example")
  const firstValue = first.draft.clauses[first.clause].content[0].content[1]
  firstValue.attrs.value = "Fifteen business days"
  assert.equal((await saveContract(pool, first.schedule, { requestId: randomUUID(), base: 2, draft: first.draft })).revision, 3)

  const firstLink = randomUUID()
  const secondLink = randomUUID()
  const format = item => item.schedule.contractId + ":" + item.pinned.id
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: snapshot.id }, firstLink, format(first)))
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: alias.id }, randomUUID(), format(first)))
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: alias.id }, secondLink, format(second)))
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: snapshot.id }, randomUUID(), format(unrelated)))

  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const linkPath = item => new URL(project).pathname + "/contracts/" + item.schedule.contractId + "?revision=2&clause=" + item.clause
  const firstSource = page => sources(page).getByRole("link", { name: /^Five business days · Services schedule · Accepted inspection terms · revision 2$/ })
  const secondSource = page => sources(page).getByRole("link", { name: /^Ten business days · Testing schedule/ })
  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  await owner.getByText(prompt, { exact: true }).waitFor()
  await firstSource(owner).waitFor()
  await secondSource(owner).waitFor()
  await sources(owner).getByText(differing, { exact: true }).waitFor()
  assert.equal(await firstSource(owner).getAttribute("href"), linkPath(first))
  assert.equal(await secondSource(owner).getAttribute("href"), linkPath(second))
  assert.equal(await firstSource(owner).getAttribute("target"), "_blank")
  assert.equal(await sources(owner).getByRole("link").count(), 2)
  assert.equal(await sources(owner).getByText("Fifteen business days", { exact: false }).count(), 0)
  assert.equal(await sources(owner).getByText("Confidential example", { exact: false }).count(), 0)

  const report = contract + "/checks?snapshot=" + snapshot.id
  assert.equal(await owner.getByText(precedence, { exact: true }).count(), 0)
  await owner.goto(report)
  await firstSource(owner).waitFor()
  assert.equal(await owner.getByText(precedence, { exact: true }).count(), 0)

  await owner.goto(contract)
  const guidance = owner.getByLabel("Guidance level")
  await openPanelTab(owner, "Questions")
  await guidance.selectOption("Deep Review")
  await owner.getByText(support, { exact: true }).waitFor()
  await related(owner).getByRole("link", { name: /Pricing schedule/ }).waitFor()
  const acceptedSchedule = related(owner).getByRole("link", {
    name: "Services schedule · Accepted inspection terms · revision 2", exact: true,
  })
  assert.equal(await related(owner).getByRole("link").count(), 3)
  assert.equal(await acceptedSchedule.getAttribute("href"), new URL(project).pathname + "/contracts/" + first.schedule.contractId + "?revision=2")
  const [linkedPage] = await Promise.all([owner.waitForEvent("popup"), acceptedSchedule.click()])
  await linkedPage.getByText("The inspection window is", { exact: false }).first().waitFor()
  await linkedPage.close()

  const precedenceCard = owner.locator(".drafting-question").filter({ hasText: precedence })
  await precedenceCard.getByText("Record a decision", { exact: true }).click()
  const privateReason = "Agree which instructions apply before circulation."
  await precedenceCard.getByLabel("Answer or reason").fill(privateReason)
  await precedenceCard.getByRole("button", { name: "Defer", exact: true }).click()
  await owner.getByText("Saved decisions (1)", { exact: true }).waitFor()
  await guidance.selectOption("Balanced")
  assert.equal(await owner.getByText(support, { exact: true }).count(), 0)
  await owner.getByText("Saved decisions (1)", { exact: true }).click()
  await precedenceCard.getByRole("paragraph").filter({ hasText: privateReason }).waitFor()
  const historyHref = await precedenceCard.getByRole("link", { name: /decision history.*What should happen/i }).getAttribute("href")
  await owner.goto(new URL(historyHref, origin).href)
  await owner.getByText(precedence, { exact: true }).waitFor()
  await owner.getByText(privateReason, { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)

  await owner.goto(report)
  await firstSource(owner).waitFor()
  await owner.getByText(precedence, { exact: true }).waitFor()
  assert.equal(await owner.getByText(support, { exact: true }).count(), 0)
  assert.equal(await related(owner).getByRole("link", { name: /Testing schedule/ }).count(), 0)
  assert.equal(await related(owner).getByRole("link").count(), 2)
  assert.equal(await secondSource(owner).count(), 0)
  assert.equal(await sources(owner).getByText(differing, { exact: true }).count(), 0)
  await owner.goto(contract + "/checks?snapshot=" + alias.id)
  await secondSource(owner).waitFor()
  await sources(owner).getByText(differing, { exact: true }).waitFor()

  const colleague = { email: "inspection-reviewer@example.test", name: "Schedule reviewer", role: "reviewer", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, reviewer, colleague)
  await enrolFirstSession(reviewer, { origin, ...colleague })
  await reviewer.goto(report)
  await reviewer.getByRole("heading", { name: "Integrity check", exact: true }).waitFor()
  assert.equal(await sources(reviewer).count(), 0)
  const reviewerId = (await listProjectAccess(pool, scope)).find(person => person.email === colleague.email).id
  assert.deepEqual(await listDraftingScheduleEvidence(pool, { ...scope, actorId: reviewerId }, 2, {
    snapshotId: snapshot.id, includeInspection: true,
  }), { agreementRevision: 2, schedules: [], inspectionSources: [] })
  assert.equal(await reviewer.getByText(precedence, { exact: true }).count(), 0)

  assert(await unlinkSnapshotSchedule(pool, { ...scope, snapshotId: snapshot.id }, firstLink))
  await owner.goto(report)
  await owner.getByText(prompt, { exact: true }).waitFor()
  assert.equal(await sources(owner).count(), 0)
  const current = await readContract(pool, scope)
  current.draft.clauses[current.draft.order[0]].content[0].content = [{ type: "text", text: "New agreement wording." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: current.draft })).revision, 3)
  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  await owner.getByText(prompt, { exact: true }).waitFor()
  assert.equal(await sources(owner).count(), 0)

  const directory = workspace + "/questions"
  const queueItem = page => page.getByText(precedence, { exact: true })
  await owner.goto(directory)
  await owner.getByRole("heading", { name: "Open drafting questions", exact: true }).waitFor()
  assert.equal(await queueItem(owner).count(), 0)
  assert.equal(await owner.getByText(support, { exact: true }).count(), 0)
  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  await guidance.selectOption("Deep Review")
  await owner.getByText("Saved decisions (1)", { exact: true }).click()
  await precedenceCard.getByText("Update decision", { exact: true }).click()
  await precedenceCard.getByLabel("Answer or reason").fill("Revisit instructions after the draft changed.")
  await precedenceCard.getByRole("button", { name: "Reopen question" }).click()
  await precedenceCard.getByText("Record a decision", { exact: true }).waitFor()
  await owner.goto(directory)
  await queueItem(owner).waitFor()
  assert.equal(await owner.getByText(support, { exact: true }).count(), 0)
  assert.equal(await owner.getByText("Revisit instructions after the draft changed.", { exact: true }).count(), 0)

  await reviewer.goto(directory)
  assert.equal(await queueItem(reviewer).count(), 0)
  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  await precedenceCard.getByText("Record a decision", { exact: true }).click()
  await precedenceCard.getByLabel("Answer or reason").fill("No linked schedules apply to this revision.")
  await precedenceCard.getByRole("button", { name: "Mark inapplicable" }).click()
  await owner.getByText("Saved decisions (1)", { exact: true }).waitFor()
  await owner.goto(directory)
  assert.equal(await queueItem(owner).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 3)

  const exported = await owner.request.get(contract + "/checks/report?snapshot=" + alias.id)
  assert.equal(exported.status(), 200)
  const exportedText = await exported.text()
  for (const privateText of ["Ten business days", precedence, privateReason]) assert(!exportedText.includes(privateText))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
