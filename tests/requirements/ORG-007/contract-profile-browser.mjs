// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { changeContractCompanyProfile, createContract, duplicateContractSnapshot, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot, restoreContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const companyField = page => page.getByLabel("Company profile version", { exact: true })
const saveSelection = page => page.getByRole("button", { name: "Save company profile selection", exact: true })

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const stale = await ownerContext.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, stale, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const settings = contract + "/settings"
  assert(await createProject(pool, scope, scope.projectId, "Pinned company profile project"))
  assert(await createContract(pool, scope, "Synthetic company profile agreement"))
  await owner.goto(settings)
  const company = owner.getByRole("region", { name: "Contracting company profile", exact: true })
  await company.getByRole("link", { name: "Open company profile", exact: true }).waitFor()

  const firstProfile = {
    legalName: "Original Fixture Limited", tradingName: "First Fixture", registrationCountry: "United Kingdom",
    registrationNumber: "00000001", taxIdentifier: "Private tax fixture",
    registeredAddress: "Private registered address fixture", paymentTerms: "Private payment fixture",
  }
  const thirdProfile = { ...firstProfile, legalName: "Current Fixture Limited" }
  for (const [base, details] of [firstProfile, { ...firstProfile, registeredAddress: "" }, thirdProfile].entries()) {
    assert.equal(await saveCompanyProfile(pool, scope, { base, details, requestId: randomUUID() }), "saved")
  }
  const other = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Independent fixture company"))
  for (let base = 0; base < 4; base++) {
    assert.equal(await saveCompanyProfile(pool, other, {
      base, details: { ...firstProfile, legalName: "Other Fixture Limited" }, requestId: randomUUID(),
    }), "saved")
  }

  await owner.reload()
  await stale.goto(settings)
  assert.deepEqual(await companyField(owner).locator("option").allTextContents(),
    ["No profile selected", "Current Fixture Limited · Version 3", "Original Fixture Limited · Version 1"])
  assert.equal(await company.getByText(/Private registered address|Private tax fixture|Other Fixture Limited/).count(), 0)
  for (const version of [2, 4]) {
    assert.equal((await changeContractCompanyProfile(pool, scope, { base: 1, version, requestId: randomUUID() })).status, "unavailable")
  }
  await companyField(stale).selectOption("3")
  await companyField(owner).selectOption("1")
  await saveSelection(owner).click()
  await owner.getByText("Synthetic company profile agreement · Revision 2", { exact: true }).waitFor()
  assert.equal(await companyField(owner).inputValue(), "1")
  assert.equal((await readContract(pool, scope)).companyProfileVersion, 1)
  await saveSelection(stale).click()
  await stale.getByRole("alert").getByText(/The draft changed/).waitFor()

  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Original company version" })
  const pin = { requestId: randomUUID(), base: 2, version: 3 }
  assert(snapshot)
  assert.equal((await changeContractCompanyProfile(pool, scope, pin)).revision, 3)
  assert.equal((await changeContractCompanyProfile(pool, scope, pin)).revision, 3)
  assert.equal((await changeContractCompanyProfile(pool, scope, { ...pin, requestId: randomUUID(), base: 3 })).revision, 3)

  const invited = { name: "Profile fixture editor", email: "contract-profile-editor@example.test", role: "editor", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, editor, invited)
  await enrolFirstSession(editor, { origin, ...invited })
  const editorId = (await listProjectAccess(pool, scope)).find(colleague => colleague.email === invited.email)?.id
  assert(editorId)
  const editorScope = { ...scope, actorId: editorId }
  assert.equal((await changeContractCompanyProfile(pool, editorScope, { ...pin, requestId: randomUUID(), base: 3, version: 1 })).status, "unavailable")
  await editor.goto(settings)
  assert.equal(await editor.getByRole("heading", { name: "Contracting company profile", exact: true }).count(), 0)
  assert.equal((await editor.request.get(settings + "/company-names")).status(), 404)

  const beforeEdit = await readContract(pool, editorScope)
  assert.equal(beforeEdit.companyProfileVersion, null)
  const changed = structuredClone(beforeEdit.draft)
  changed.clauses[changed.order[0]].content[0].content = [{ type: "text", text: "Ordinary draft change by the project editor." }]
  assert.equal((await saveContract(pool, editorScope, { requestId: randomUUID(), base: 3, draft: changed })).revision, 4)
  assert.equal((await readContract(pool, scope)).companyProfileVersion, 3)
  const compare = contract + "/versions?compare=2&against=4"
  await owner.goto(compare)
  const profileChange = owner.getByRole("region", { name: "Company profile selection changed", exact: true })
  await profileChange.getByText("Profile version 1", { exact: true }).waitFor()
  await profileChange.getByText("Profile version 3", { exact: true }).waitFor()
  await editor.goto(compare)
  assert.equal(await editor.getByRole("region", { name: "Company profile selection changed", exact: true }).count(), 0)

  const restored = await restoreContractSnapshot(pool, editorScope, snapshot.id, { requestId: randomUUID(), base: 4 })
  assert.equal(restored.revision, 5)
  assert.equal((await readContract(pool, scope)).companyProfileVersion, 1)
  assert.equal((await readContract(pool, scope, 4)).companyProfileVersion, 3)
  const copy = await duplicateContractSnapshot(pool, scope, { snapshotId: snapshot.id, copyId: randomUUID(), title: "Independent company selection" })
  assert(copy)
  assert.equal((await readContract(pool, { ...scope, contractId: copy.id })).companyProfileVersion, null)

  await owner.goto(settings)
  await companyField(owner).selectOption("")
  await saveSelection(owner).click()
  await owner.getByText("Synthetic company profile agreement · Revision 6", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).companyProfileVersion, null)
  assert.equal((await readContract(pool, scope, snapshot.revision)).companyProfileVersion, 1)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
