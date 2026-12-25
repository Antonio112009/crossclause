// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import {
  changeContractDraftingBrief, changeContractGoverningLaw, changeContractReviewDates, createContract, readContract, saveContract,
} from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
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
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(), contractId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createProject(pool, scope, scope.projectId, "Referral project"))
  assert(await createContract(pool, scope, "Synthetic referral agreement"))
  const contract = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`

  let revision = 1
  const pin = async () => {
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision, name: `Revision ${revision} review` })
    assert(snapshot)
    return snapshot.id
  }
  const advance = async (change, input) => {
    const saved = await change(pool, scope, { requestId: randomUUID(), base: revision, ...input })
    assert.equal(saved.status, "saved")
    revision += 1
    assert.equal((await readContract(pool, scope)).revision, revision)
    return pin()
  }
  const addNote = async () => {
    const { draft } = await readContract(pool, scope)
    const note = "clause-" + randomUUID()
    draft.order.push(note)
    draft.clauses[note] = { type: "doc", attrs: { title: `Note ${revision}` },
      content: [{ type: "paragraph", content: [{ type: "text", text: "Staff work remotely." }] }] }
    return advance(saveContract, { draft })
  }

  let snapshotId = await pin()
  let [finding] = (await readSnapshotIntegrity(pool, scope, snapshotId)).findings
  const decide = async (outcome, reason) => assert.equal(await recordIntegrityDecision(pool, scope, {
    id: randomUUID(), snapshotId, finding: finding.id, replaces: null, outcome, reason }), "saved")
  for (const reason of ["", "   "]) {
    assert.equal(await recordIntegrityDecision(pool, scope, {
      id: randomUUID(), snapshotId, finding: finding.id, replaces: null, outcome: "dismissed", reason }), "invalid")
  }
  const earlier = async () => {
    const report = await readSnapshotIntegrity(pool, scope, snapshotId)
    assert(report.findings.some(item => item.id === finding.id))
    assert.equal(report.decisions.size, 0)
    return report.previous.map(item => item.outcome)
  }

  // A referral is still waiting for someone, so only closed decisions are offered on the next revision.
  const findings = page.getByRole("region", { name: "Findings", exact: true })
  const row = findings.getByRole("listitem").filter({ hasText: "Empty clause" })
  const status = findings.getByRole("combobox", { name: "Decision status", exact: true })
  const filter = async value => {
    await status.selectOption(value)
    await findings.getByRole("button", { name: "Filter findings", exact: true }).click()
    await page.waitForURL(url => url.searchParams.get("decision") === value)
  }
  const referral = "A specialist should confirm whether this clause is needed."
  await page.goto(`${contract}/checks?snapshot=${snapshotId}`)
  await row.getByText("Record decision", { exact: true }).click()
  await row.getByLabel("Decision", { exact: true }).selectOption("referred")
  await row.getByLabel("Reason for this decision", { exact: true }).fill(referral)
  await row.getByRole("button", { name: "Save decision", exact: true }).click()
  await row.getByText(referral, { exact: true }).waitFor()
  await filter("referred")
  await row.getByText(/^Referred for review · /).waitFor()
  await filter("dismissed")
  await findings.getByText("No findings match these filters.", { exact: true }).waitFor()
  const markdown = await (await page.request.get(`${contract}/checks/report?snapshot=${snapshotId}`)).text()
  assert(markdown.includes("Referred for review") && markdown.includes(referral))
  snapshotId = await addNote()
  assert.deepEqual(await earlier(), [])

  await decide("dismissed", "The heading is a placeholder.")
  await page.goto(`${contract}/checks?snapshot=${snapshotId}&decision=dismissed`)
  await row.getByText(/^Dismissed · /).waitFor()
  snapshotId = await addNote()
  assert.deepEqual(await earlier(), ["dismissed"])

  for (const [change, input] of [
    [changeContractGoverningLaw, { law: { code: "SC", customName: null } }],
    [changeContractReviewDates, { dates: { execution: "2027-01-15", assessment: "2027-01-10" } }],
    [changeContractDraftingBrief, { brief: { paymentTiming: "after-acceptance" } }],
  ]) {
    await decide("dismissed", "The heading is a placeholder.")
    snapshotId = await advance(change, input)
    assert.deepEqual(await earlier(), [], change.name)
  }

  // The dismissed reference stays unchanged while another clause it depends on is edited.
  const { draft } = await readContract(pool, scope)
  const [cited, unrelated] = draft.order.filter(id => id !== finding.clause)
  const reference = target => ({ type: "reference", attrs: { target } })
  draft.clauses[finding.clause].content = [{ type: "paragraph", content: [
    { type: "text", text: "See " }, reference(cited), { type: "text", text: " and " }, reference("clause-" + randomUUID()),
  ] }]
  snapshotId = await advance(saveContract, { draft })
  finding = (await readSnapshotIntegrity(pool, scope, snapshotId)).findings.find(item => item.kind === "broken-reference")
  for (const [edited, expected] of [[unrelated, ["dismissed"]], [cited, []]]) {
    await decide("dismissed", "The schedule will be added later.")
    draft.clauses[edited].content = [{ type: "paragraph", content: [{ type: "text", text: "Staff work from the office." }] }]
    snapshotId = await advance(saveContract, { draft })
    assert.deepEqual(await earlier(), expected)
  }

  draft.clauses[finding.clause].content = [{ type: "paragraph", content: [{ type: "text", text: "The parties agree these terms." }] }]
  snapshotId = await advance(saveContract, { draft })
  await page.goto(`${contract}/checks?snapshot=${snapshotId}`)
  await findings.getByText(/^All checked clauses contain content/).waitFor()
  assert.equal(await findings.getByRole("button", { name: "Filter findings", exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
