// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot, restoreContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractReviewDates, createContract, duplicateContractSnapshot, readContract } from "../../../src/server/contracts.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const owner = await browser.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Legal scope fixture")
  await owner.getByRole("button", { name: "Create project", exact: true }).click()
  await owner.getByRole("heading", { name: "Legal scope fixture", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const governingLaw = owner.getByRole("combobox", { name: "Governing law", exact: true })
  const choices = await governingLaw.getByRole("option").allTextContents()
  assert.deepEqual(choices, ["Choose later", "England and Wales", "Scotland", "Northern Ireland", "Other legal system"])
  assert.equal(await governingLaw.inputValue(), "")
  await governingLaw.selectOption("other")
  const namedLaw = owner.getByRole("textbox", { name: "Name of legal system", exact: true })
  assert.equal(await namedLaw.getAttribute("required"), "")
  await namedLaw.fill("Fictional legal region")
  await governingLaw.selectOption("")
  await namedLaw.waitFor({ state: "hidden" })

  const cases = [
    { law: { code: "SC", customName: null }, label: "Scotland",
      prompt: "Confirm the intended execution date and assessment date for legal review." },
    { law: null, label: "To be selected",
      prompt: "Choose the governing law and confirm the intended execution date and assessment date for legal review." },
  ]
  for (const { law, label, prompt } of cases) {
    const contractId = randomUUID()
    const scope = { organisationId, projectId, contractId, actorId }
    assert(await createContract(pool, scope, "Synthetic law scope draft", undefined, law))
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Scope check" })
    assert(snapshot)
    const endpoint = project + "/contracts/" + contractId + "/checks"
    await owner.goto(endpoint + "?snapshot=" + snapshot.id)
    const review = owner.getByRole("region", { name: "Review scope", exact: true })
    await review.getByText("Governing law · " + label, { exact: true }).waitFor()
    await review.getByText("Contract structure · Legal pack unavailable", { exact: true }).waitFor()
    await review.getByText(prompt, { exact: true }).waitFor()
    await owner.getByRole("region", { name: "Coverage", exact: true }).getByText(/1 clause checked/).waitFor()

    const response = await owner.request.get(endpoint + "/report?snapshot=" + snapshot.id)
    assert.equal(response.status(), 200)
    const report = await response.text()
    assert(report.includes("- Governing law: " + label))
    assert(report.includes("- Review scope: Contract structure"))
    assert(report.includes("- Legal pack: Unavailable"))
    assert(report.includes(prompt))
    assert(!report.includes("England and Wales"))
    if (law) {
      const contract = project + "/contracts/" + contractId
      const settings = contract + "/settings"
      await owner.goto(settings)
      const execution = owner.getByLabel("Intended execution date", { exact: true })
      const assessment = owner.getByLabel("Assessment date", { exact: true })
      assert.equal(await execution.inputValue(), "")
      assert.equal(await assessment.inputValue(), "")
      await execution.fill("2028-02-29")
      await assessment.fill("2027-01-03")
      await owner.getByRole("button", { name: "Save review dates", exact: true }).click()
      await owner.waitForURL(contract)
      await owner.locator('time[datetime="2028-02-29"]').waitFor()
      await owner.locator('time[datetime="2027-01-03"]').waitFor()
      const version = await readContract(pool, scope)
      assert.equal(version.revision, 2)
      assert.deepEqual(version.draft, (await readContract(pool, scope, 1)).draft)
      assert.deepEqual(version.governingLaw, law)
      assert.deepEqual(version.reviewDates, { execution: "2028-02-29", assessment: "2027-01-03" })
      assert.equal((await changeContractReviewDates(pool, scope, {
        requestId: randomUUID(), base: 2, dates: version.reviewDates,
      })).revision, 2)

      const dated = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Dated terms" })
      await owner.goto(endpoint + "?snapshot=" + dated.id)
      await review.getByText("Intended execution date · 2028-02-29", { exact: true }).waitFor()
      await review.getByText("Assessment date · 2027-01-03", { exact: true }).waitFor()
      await review.getByText("A legal pack is required to assess this scope.", { exact: true }).waitFor()
      const datedReport = await (await owner.request.get(endpoint + "/report?snapshot=" + dated.id)).text()
      assert(datedReport.includes("- Intended execution date: 2028-02-29"))
      assert(datedReport.includes("- Assessment date: 2027-01-03"))

      const change = { requestId: randomUUID(), base: 2, dates: { execution: "2028-02-29", assessment: null } }
      const persisted = await changeContractReviewDates(pool, scope, change)
      assert.equal(persisted.revision, 3)
      assert.deepEqual(await changeContractReviewDates(pool, scope, change), persisted)
      assert.equal((await changeContractReviewDates(pool, scope, { ...change, requestId: randomUUID() })).status, "conflict")
      const awaiting = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Awaiting assessment" })
      await owner.goto(endpoint + "?snapshot=" + awaiting.id)
      await review.getByText("Confirm the assessment date for legal review.", { exact: true }).waitFor()

      assert.equal((await restoreContractSnapshot(pool, scope, dated.id, { base: 3, requestId: randomUUID() })).revision, 4)
      assert.deepEqual((await readContract(pool, scope)).reviewDates, version.reviewDates)
      const copyId = randomUUID()
      assert(await duplicateContractSnapshot(pool, scope, { copyId, snapshotId: dated.id, title: "Different synthetic agreement" }))
      assert.deepEqual((await readContract(pool, { ...scope, contractId: copyId })).reviewDates, { execution: null, assessment: null })
      await owner.goto(endpoint + "?snapshot=" + snapshot.id)
      await review.getByText("Assessment date · To be supplied", { exact: true }).waitFor()
      await review.getByText(prompt, { exact: true }).waitFor()

      await owner.goto(contract)
      const integrity = owner.getByRole("region", { name: "Integrity check", exact: true })
      await openPanelTab(owner, "Checks")
      await integrity.getByRole("button", { name: "Check saved revision", exact: true }).click()
      await integrity.getByText("Review scope", { exact: true }).click()
      await integrity.getByText("Scotland", { exact: true }).waitFor()
      await integrity.getByText("Unavailable", { exact: true }).waitFor()
      await integrity.getByText("2027-01-03", { exact: true }).waitFor()
      await integrity.getByText("A legal pack is required to assess this scope.", { exact: true }).waitFor()
      const available = await changeContractReviewDates(pool, scope, {
        requestId: randomUUID(), base: 4, dates: { execution: "2028-02-29", assessment: null },
      })
      assert.equal(available.revision, 5)
      await integrity.getByText("Revision 5 is available to check.", { exact: true }).waitFor()
      await integrity.getByText("2027-01-03", { exact: true }).waitFor()
      await integrity.getByRole("button", { name: "Run check again", exact: true }).click()
      await integrity.getByText("Confirm the assessment date for legal review.", { exact: true }).waitFor()
      assert.equal(await integrity.getByText("2027-01-03", { exact: true }).count(), 0)
    }
  }
} finally {
  await Promise.all([browser.close(), pool.end()])
}
