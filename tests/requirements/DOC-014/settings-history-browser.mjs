// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { targetTitle } from "../../../src/lib/contract.ts"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { saveCompanyBankDetails } from "../../../src/server/company-bank-details.ts"
import { saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { listContractEditGroups } from "../../../src/server/contract-edit-history.ts"
import {
  changeContractCompanyProfile, changeContractDraftingBrief, changeContractGoverningLaw,
  changeContractLetterhead, changeContractReviewDates, createContract, readContract, saveContract,
} from "../../../src/server/contracts.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const historyRegion = page => page.getByRole("region", { name: "Edit history", exact: true })
const rows = page => historyRegion(page).getByRole("listitem")
const revisionRows = page => rows(page).locator(".organisation-title > span:first-of-type").allTextContents()

try {
  const [owner, editor, reader] = await Promise.all([browser.newPage(), browser.newPage(), browser.newPage()])
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Contract settings history"))
  assert(await createContract(pool, scope, "Synthetic settings agreement"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const historyHref = contract + "/versions?history=edits"
  await owner.goto(project + "/people")
  const colleague = { role: "editor", email: "settings-editor@example.test", name: "Settings Editor", password }
  const observer = { role: "reader", email: "settings-reader@example.test", name: "Settings Reader", password }
  for (const [page, person] of [[editor, colleague], [reader, observer]]) {
    await registerColleague(owner, page, person)
    await enrolFirstSession(page, { origin, ...person })
  }
  const grants = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: grants.find(item => item.email === colleague.email).id }
  const readerScope = { ...scope, actorId: grants.find(item => item.email === observer.email).id }

  const letterheadId = randomUUID()
  const layoutName = "Synthetic history layout"
  assert.equal(await saveLetterhead(pool, scope, {
    id: letterheadId, base: 0, requestId: randomUUID(), details: { ...plainLetterhead, name: layoutName },
  }), "saved")
  assert.equal(await saveCompanyProfile(pool, scope, { base: 0, requestId: randomUUID(), details: {
    legalName: "Synthetic history company", registrationCountry: "United Kingdom", registeredAddress: "1 Example Street",
    tradingName: "", registrationNumber: "", taxIdentifier: "",
  } }), "saved")

  const initialDates = { execution: "2042-06-01", assessment: null }
  const brief = { agreedTerms: "Private terms discussed with the synthetic client" }
  const lawRequest = { requestId: randomUUID(), base: 1, law: { code: "EW", customName: null } }
  const changedLaw = await changeContractGoverningLaw(pool, editorScope, lawRequest)
  assert.equal(changedLaw.revision, 2)
  assert.equal((await changeContractLetterhead(pool, editorScope, { requestId: randomUUID(), base: 2,
    selection: { id: letterheadId, version: 1 } })).revision, 3)
  assert.equal((await changeContractReviewDates(pool, editorScope, { requestId: randomUUID(), base: 3,
    dates: initialDates })).revision, 4)
  assert.equal((await changeContractDraftingBrief(pool, editorScope, { requestId: randomUUID(), base: 4, brief })).revision, 5)
  const profileRequest = { requestId: randomUUID(), base: 5, version: 1 }
  assert.equal((await changeContractCompanyProfile(pool, scope, profileRequest)).revision, 6)
  for (const request of [profileRequest, { ...profileRequest, requestId: randomUUID(), base: 6 }]) {
    assert.equal((await changeContractCompanyProfile(pool, scope, request)).revision, 6)
  }
  assert.deepEqual(await changeContractGoverningLaw(pool, editorScope, lawRequest), changedLaw)

  const observed = activeScope => listContractEditGroups(pool, activeScope).then(result =>
    result.groups.map(group => [group.firstRevision, group.lastRevision, group.setting]))
  assert.deepEqual(await observed(scope), [
    [6, 6, "companyProfile"], [5, 5, "draftingBrief"], [4, 4, "reviewDates"], [3, 3, "letterhead"], [2, 2, "governingLaw"],
  ])
  assert.deepEqual(await observed(editorScope), [
    [5, 5, "draftingBrief"], [4, 4, "reviewDates"], [3, 3, "letterhead"], [2, 2, "governingLaw"],
  ])
  assert.deepEqual(await observed(readerScope), [[4, 4, "reviewDates"], [3, 3, "letterhead"], [2, 2, "governingLaw"]])

  for (let base = 6; base < 33; base++) {
    const assessment = `2042-07-${String(base - 5).padStart(2, "0")}`
    assert.equal((await changeContractReviewDates(pool, scope, {
      requestId: randomUUID(), base, dates: { ...initialDates, assessment },
    })).revision, base + 1)
  }
  await Promise.all([owner.goto(historyHref), editor.goto(historyHref), reader.goto(historyHref)])
  assert.equal(await rows(reader).count(), 30)
  assert.equal(await historyRegion(reader).getByRole("link", { name: "Older edits", exact: true }).count(), 0)
  await historyRegion(editor).getByRole("link", { name: "Older edits", exact: true }).click()
  await rows(editor).getByText("Revision 2 · Settings Editor (you) · Editor", { exact: true }).waitFor()
  assert.deepEqual(await revisionRows(editor), ["Revision 2 · Settings Editor (you) · Editor"])
  await historyRegion(owner).getByRole("link", { name: "Older edits", exact: true }).click()
  await rows(owner).getByText("Revision 2 · Settings Editor · Editor", { exact: true }).waitFor()
  assert.deepEqual(await revisionRows(owner), ["Revision 3 · Settings Editor · Editor", "Revision 2 · Settings Editor · Editor"])

  await owner.goto(historyHref)
  const links = []
  for (const [name, before, last, expected, author] of [
    ["Governing law changed", 1, 2, "England and Wales", colleague.name],
    ["Client layout changed", 2, 3, layoutName + " · Version 1", colleague.name],
    ["Review dates changed", 3, 4, initialDates.execution, colleague.name],
    ["Drafting brief changed", 4, 5, brief.agreedTerms, colleague.name],
    ["Company profile selection changed", 5, 6, "Profile version 1", "Browser Owner (you)"],
  ]) {
    const row = rows(owner).filter({ has: owner.getByRole("link", { name: `View changes from revision ${before} to ${last}`, exact: true }) })
    if (!await row.count()) await historyRegion(owner).getByRole("link", { name: "Older edits", exact: true }).click()
    await row.getByText(name, { exact: true }).waitFor()
    await row.getByText(`Revision ${last} · ${author} · Editor`, { exact: true }).waitFor()
    assert.match(await row.locator("time").getAttribute("datetime"), /Z$/)
    await row.getByRole("link", { name: `View changes from revision ${before} to ${last}`, exact: true }).click()
    const comparison = owner.getByRole("region", { name: `Revision ${before} compared with ${last}`, exact: true })
    const settings = comparison.getByRole("region", { name, exact: true })
    if (last === 4) {
      await settings.locator(`time[datetime="${expected}"]`).waitFor()
      assert.equal(await settings.locator('time[datetime^="2042-07"]').count(), 0)
    } else await settings.getByText(expected, { exact: true }).waitFor()
    links.push(owner.url())
    await owner.goto(historyHref)
  }

  await reader.goto(links[3])
  const readerComparison = reader.getByRole("region", { name: "Revision 4 compared with 5", exact: true })
  assert.equal(await readerComparison.getByRole("region", { name: "Drafting brief changed", exact: true }).count(), 0)
  assert.equal(await reader.getByText(brief.agreedTerms, { exact: true }).count(), 0)
  await editor.goto(links[4])
  const editorComparison = editor.getByRole("region", { name: "Revision 5 compared with 6", exact: true })
  assert.equal(await editorComparison.getByRole("region", { name: "Company profile selection changed", exact: true }).count(), 0)

  // Wording added from the company's bank details is an entry of its own.
  assert.equal(await saveCompanyBankDetails(pool, scope, {
    base: 0, requestId: randomUUID(), instructions: "Synthetic payee RowanCurrentAccount",
  }), "saved")
  const { draft } = await readContract(pool, scope)
  const [clause] = draft.order
  const inclusion = { requestId: randomUUID(), base: 33, bankDetails: { version: 1, clause } }
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await saveContract(pool, scope, inclusion)).revision, 34)
  assert.equal((await changeContractReviewDates(pool, scope, { requestId: randomUUID(), base: 34, dates: initialDates })).revision, 35)
  for (const [page, author] of [[owner, "Browser Owner (you)"], [reader, "Browser Owner"]]) {
    await page.goto(historyHref)
    const row = rows(page).filter({ hasText: "Revision 34" })
    await row.getByText(`Bank details added to “${targetTitle(clause, draft.clauses)}”`, { exact: true }).waitFor()
    await row.getByText(`Revision 34 · ${author} · Editor`, { exact: true }).waitFor()
    assert.doesNotMatch(await row.textContent(), /version/i)
    await row.getByRole("link", { name: "View changes from revision 33 to 34", exact: true }).click()
    await page.getByRole("region", { name: "Revision 33 compared with 34", exact: true }).getByText(/RowanCurrentAccount/).first().waitFor()
  }

  await owner.goto(project + "/people")
  const revoke = owner.getByRole("button", { name: "Remove access for " + colleague.name, exact: true })
  await revoke.click()
  await revoke.waitFor({ state: "hidden" })
  assert.equal((await editor.request.get(historyHref)).status(), 404)
  assert.equal((await editor.request.get(links[3])).status(), 404)
  assert.deepEqual(await observed(editorScope), [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
