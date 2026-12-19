// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft, removeClause } from "../../../src/lib/contract.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { linkSnapshotSchedule, readSnapshotScheduleRegister, unlinkSnapshotSchedule } from "../../../src/server/snapshot-schedules.ts"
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
  await page.getByText(`Synthetic integrity agreement · ${name} · Revision ${revision} · Rules version 4`, { exact: true }).waitFor()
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
  incomplete.clauses.acceptance.attrs = { ...incomplete.clauses.acceptance.attrs, parent: "services" }
  incomplete.clauses.payment.attrs = { ...incomplete.clauses.payment.attrs, parent: "acceptance" }
  incomplete.clauses.payment.content = [{ type: "paragraph" }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: incomplete })).status, "saved")
  const report = await openReport(owner, contract, 2, "Needs clarification")
  await coverage(owner).getByText("5 clauses checked for empty bodies, unresolved internal references, unfilled drafting fields and repeated clause numbers.", { exact: true }).waitFor()
  await coverage(owner).getByText(/Coverage gaps include schedule contents/).waitFor()
  await coverage(owner).getByText("Starter structure is unavailable for this snapshot.", { exact: true }).waitFor()
  const noSchedules = "No schedules are linked to this snapshot."
  await coverage(owner).getByText(noSchedules, { exact: true }).waitFor()
  const broken = findings(owner).getByRole("listitem").filter({ hasText: "1 unresolved internal reference" })
  const empty = findings(owner).getByRole("listitem").filter({ hasText: "Empty clause" })
  await broken.getByText("1.1. Delivery and acceptance", { exact: true }).waitFor()
  await empty.getByText("1.1.1. Fees and payment", { exact: true }).waitFor()
  assert.equal(await findings(owner).getByRole("listitem").count(), 2)
  assert.equal((await reader.request.get(report)).status(), 404)
  const sectionToggle = coverage(owner).getByText("Coverage by section", { exact: true })
  const sections = coverage(owner).getByRole("list", { name: "Coverage by section", exact: true })
  const scopeHeading = "1. Scope of services"
  const scopeSummary = "Checked 3 clauses · 2 findings"
  const scopeLink = sections.getByRole("link", { name: scopeHeading, exact: true })
  const scopeHref = new URL(contract).pathname + "?revision=2&clause=services"
  await sectionToggle.click()
  await scopeLink.waitFor()
  assert.equal(await scopeLink.getAttribute("href"), scopeHref)
  assert.deepEqual(await sections.getByRole("link").allTextContents(), [scopeHeading, "2. Confidentiality", "3. Term and termination"])
  await sections.getByRole("listitem").filter({ hasText: scopeHeading }).getByText(scopeSummary, { exact: false }).waitFor()
  assert.equal(await sections.getByRole("listitem").filter({ hasText: "Checked 1 clause · 0 findings" }).count(), 2)

  await findings(owner).getByLabel("Finding type", { exact: true }).selectOption("empty-clause")
  await button(findings(owner), "Filter findings").click()
  await owner.waitForURL(/type=empty-clause/)
  assert.equal(await findings(owner).getByRole("listitem").count(), 1)
  await sectionToggle.click()
  await sections.getByText(scopeSummary, { exact: false }).waitFor()
  await owner.goto(report)

  const source = { ...scope, snapshotId: new URL(report).searchParams.get("snapshot") }
  const scheduleScope = { ...scope, contractId: randomUUID() }
  const scheduleTitle = "Synthetic fees schedule"
  const scheduleName = "Agreed fee table"
  assert(await createContract(pool, scheduleScope, scheduleTitle))
  const schedule = await nameContractSnapshot(pool, scheduleScope, { id: randomUUID(), revision: 1, name: scheduleName })
  assert(schedule)
  assert(await linkSnapshotSchedule(pool, source, randomUUID(), `${scheduleScope.contractId}:${schedule.id}`))
  assert.equal((await saveContract(pool, scheduleScope, { requestId: randomUUID(), base: 1, draft: valid })).status, "saved")
  const register = await readSnapshotScheduleRegister(pool, source)
  assert.equal(register.links[0].headRevision, 2)

  await owner.reload()
  await coverage(owner).getByText("These schedules are linked to this snapshot. Their contents are outside this check.", { exact: true }).waitFor()
  const scheduleLabel = `${scheduleTitle} · ${scheduleName} · Revision 1`
  const schedulePath = new URL(project).pathname + "/contracts/" + scheduleScope.contractId + "?revision=1"
  const linkedSchedule = coverage(owner).getByRole("link", { name: scheduleLabel, exact: true })
  await linkedSchedule.waitFor()
  assert.equal(await linkedSchedule.getAttribute("href"), schedulePath)
  const markdownHref = contract + "/checks/report?snapshot=" + source.snapshotId
  const markdown = await owner.request.get(markdownHref)
  assert.equal(markdown.status(), 200)
  const exportText = await markdown.text()
  assert(exportText.includes(`[${scheduleLabel}](${origin}${schedulePath})`))
  assert(exportText.includes(`- [${scopeHeading}](${origin}${scopeHref}) · ${scopeSummary}`))
  assert.equal((await reader.request.get(markdownHref)).status(), 404)
  await reader.goto(contract + "/versions")
  assert.equal(await check(reader, "Needs clarification").count(), 0)

  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: valid })).status, "saved")
  await openReport(owner, contract, 3, "Resolved terms")
  await coverage(owner).getByText(/^6 clauses checked/).waitFor()
  await sectionToggle.click()
  await sections.getByRole("link", { name: "1. Definitions", exact: true }).waitFor()
  assert.equal(await sections.getByRole("listitem").filter({ hasText: "Checked 1 clause · 0 findings" }).count(), 6)
  await coverage(owner).getByText(noSchedules, { exact: true }).waitFor()
  await findings(owner).getByText("All checked clauses contain content, internal references resolve and no drafting markers or repeated clause numbers were found.", { exact: true }).waitFor()
  await owner.goto(report)
  await linkedSchedule.waitFor()
  assert(await unlinkSnapshotSchedule(pool, source, register.links[0].linkId))
  await owner.reload()
  await coverage(owner).getByText(noSchedules, { exact: true }).waitFor()
  assert(!(await (await owner.request.get(markdownHref)).text()).includes(scheduleLabel))
  assert.equal(await findings(owner).getByRole("listitem").count(), 2)
  await sectionToggle.click()
  await sections.getByText(scopeSummary, { exact: false }).waitFor()
  await scopeLink.click()
  await owner.waitForURL(origin + scopeHref)
  await owner.goto(report)
  await broken.getByRole("link", { name: "Open 1.1. Delivery and acceptance in revision 2", exact: true }).click()
  await owner.waitForURL(contract + "?revision=2&clause=acceptance")
  await owner.getByTestId("canvas").getByRole("button", { name: "Unresolved reference", exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
