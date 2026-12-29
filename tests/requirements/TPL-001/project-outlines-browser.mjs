// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { createClauseNote, listContractNotes } from "../../../src/server/contract-notes.ts"
import { changeContractCompanyProfile, changeContractDraftingBrief, createContractFromProjectTemplate, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { linkSnapshotSchedule, readSnapshotScheduleRegister } from "../../../src/server/snapshot-schedules.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const other = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project outlines fixture"))
  assert(await createProject(pool, other, other.projectId, "Separate project fixture"))
  const project = workspace + "/projects/" + scope.projectId
  const library = project + "/templates/project"
  const headers = ["Service scope", "Inspection period", "Invoice deadline"]
  const outline = "Installation outline"
  const purpose = "A starting outline for repeat installations."
  const reusable = "Document the agreed installation scope."
  await owner.goto(project + "/contracts/new")
  await owner.getByRole("link", { name: /Starter template/ }).click()
  await owner.getByRole("link", { name: "Project templates", exact: true }).click()
  await owner.getByText("No project templates yet.", { exact: true }).waitFor()
  await owner.getByText("Create a template outline", { exact: true }).click()
  await owner.getByLabel("Template name", { exact: true }).fill(outline)
  await owner.getByLabel("Purpose", { exact: true }).fill(purpose)
  await owner.getByLabel("Clause headings, one per line", { exact: true }).fill(headers.join("\n"))
  await owner.getByText("Reusable clause wording", { exact: true }).click()
  await owner.getByRole("group", { name: "Reusable clause wording", exact: true })
    .getByLabel("1. Service scope", { exact: true }).fill(reusable)
  await owner.getByText("Inputs to collect", { exact: true }).click()
  await owner.getByRole("checkbox", { name: "Currency", exact: true }).check()
  await owner.getByRole("checkbox", { name: "Other party", exact: true }).check()
  await owner.getByRole("button", { name: "Save template outline", exact: true }).click()
  await owner.waitForURL(/\/templates\/project\?template=[a-f0-9-]+$/)
  const templateUrl = owner.url()
  const id = new URL(templateUrl).searchParams.get("template")
  const source = { id, version: 1 }
  await owner.getByRole("heading", { name: outline, exact: true }).waitFor()
  await owner.getByRole("region", { name: outline, exact: true }).getByRole("paragraph").filter({ hasText: purpose }).waitFor()
  const previewHeadings = owner.locator(".template-preview ol > li")
  assert.equal(await previewHeadings.nth(0).locator("p").textContent(), reusable)
  assert.deepEqual(await previewHeadings.allTextContents(), [headers[0] + reusable, ...headers.slice(1)])
  const previewInputs = page => page.getByRole("region", { name: "Inputs to collect", exact: true }).getByRole("listitem")
  assert.deepEqual(await previewInputs(owner).allTextContents(), ["Other party", "Currency"])
  const template = { name: outline, purpose, headings: headers, requiredFields: ["paymentCurrency", "otherParty"],
    clauseTexts: [reusable, "", ""] }
  assert.deepEqual((await createProjectTemplate(pool, scope, id, template))?.requiredFields, ["otherParty", "paymentCurrency"])
  assert.equal(await createProjectTemplate(pool, scope, id, { ...template, requiredFields: ["otherParty"] }), null)
  assert.equal(await createProjectTemplate(pool, scope, randomUUID(), { ...template, requiredFields: ["privateClientValue"] }), null)

  const title = "Synthetic installation agreement"
  const law = { code: "SC", customName: null }
  await owner.getByLabel("Contract title", { exact: true }).fill(title)
  await owner.getByLabel("Governing law", { exact: true }).selectOption(law.code)
  await owner.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const ownerContract = owner.url()
  const ownerScope = { ...scope, contractId: new URL(ownerContract).pathname.split("/").at(-1) }
  const stored = await readContract(pool, ownerScope)
  assert.equal(stored.revision, 1)
  assert.deepEqual(stored.draftingBrief, {})
  assert.deepEqual(stored.governingLaw, law)
  assert.deepEqual(stored.draft.order.map(key => stored.draft.clauses[key].attrs.title), headers)
  assert.equal(stored.draft.clauses[stored.draft.order[0]].content[0].content[0].text, reusable)
  assert(stored.draft.order.slice(1).every(key => !stored.draft.clauses[key].content[0].content?.length))
  const provenance = await withOrganisationRead(pool, ownerScope, async client => (await client.query(
    "SELECT project_template_id AS id, project_template_version AS version FROM crossclause.contract WHERE contract_id = $1",
    [ownerScope.contractId],
  )).rows[0])
  assert.deepEqual(provenance, source)
  assert.equal((await createContractFromProjectTemplate(pool, ownerScope, title, source, law))?.id, ownerScope.contractId)
  assert.equal(await createContractFromProjectTemplate(pool, { ...other, contractId: randomUUID() }, title, source, law), null)
  assert.equal((await owner.request.get(templateUrl.replace(scope.projectId, other.projectId))).status(), 404)

  for (const [page, role] of [[editor, "editor"], [reader, "reader"]]) {
    const colleague = { email: role + "@example.test", name: "Outline " + role, role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  assert.equal((await reader.request.get(templateUrl)).status(), 404)
  await editor.goto(templateUrl, { waitUntil: "domcontentloaded" })
  await editor.getByRole("heading", { name: outline, exact: true }).waitFor()
  assert.deepEqual(await previewInputs(editor).allTextContents(), ["Other party", "Currency"])
  await editor.getByLabel("Contract title", { exact: true }).fill("Second installation agreement")
  await editor.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await editor.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const copied = await readContract(pool, { ...scope, contractId: new URL(editor.url()).pathname.split("/").at(-1) })
  assert.deepEqual(copied.draft.order.map(key => copied.draft.clauses[key].attrs.title), headers)
  assert(copied.draft.order.every(key => !stored.draft.order.includes(key)))

  const originalOutline = await nameContractSnapshot(pool, ownerScope, { id: randomUUID(), revision: 1, name: "Original headings" })
  const longer = structuredClone(stored.draft)
  longer.clauses[longer.order[0]].content[0].content = [{ type: "text", text: "Internal body wording for the client only." }]
  for (let index = 4; index <= 41; index++) {
    const clause = `clause-${randomUUID()}`
    longer.order.push(clause)
    longer.clauses[clause] = { type: "doc", attrs: { title: "Optional section " + index,
      ...(index >= 40 && { parent: longer.order.at(-2) }) }, content: [{ type: "paragraph" }] }
  }
  assert.equal((await saveContract(pool, ownerScope, { requestId: randomUUID(), base: 1, draft: longer })).status, "saved")
  const marked = await changeContractDraftingBrief(pool, ownerScope, {
    requestId: randomUUID(), base: 2, brief: { otherParty: "Private installation client", paymentCurrency: "Synthetic currency detail" },
  })
  assert.equal(marked.status, "saved")
  const profile = { legalName: "Private source company", tradingName: "", registrationCountry: "United Kingdom", registrationNumber: "",
    taxIdentifier: "", registeredAddress: "Private source address", paymentTerms: "" }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 0, requestId: randomUUID(), details: profile }), "saved")
  const sourced = await changeContractCompanyProfile(pool, ownerScope, { base: marked.revision, version: 1, requestId: randomUUID() })
  assert.equal(sourced.status, "saved")
  const largeOutline = await nameContractSnapshot(pool, ownerScope, { id: randomUUID(), revision: sourced.revision, name: "Extended headings" })
  assert(originalOutline && largeOutline)
  assert(await createClauseNote(pool, ownerScope, { id: randomUUID(), revision: sourced.revision, clause: longer.order[0],
    reason: "note", body: "Private source discussion" }))
  const scheduleScope = { ...scope, contractId: new URL(editor.url()).pathname.split("/").at(-1) }
  const schedule = await nameContractSnapshot(pool, scheduleScope, { id: randomUUID(), revision: 1, name: "Private linked schedule" })
  assert(schedule)
  const sourceRegister = { ...ownerScope, snapshotId: largeOutline.id }
  assert(await linkSnapshotSchedule(pool, sourceRegister, randomUUID(), scheduleScope.contractId + ":" + schedule.id))
  assert.equal((await readSnapshotScheduleRegister(pool, sourceRegister)).links.length, 1)

  await owner.goto(ownerContract + "/versions")
  await owner.getByRole("link", { name: "Create a template outline from Original headings", exact: true }).click()
  const sourceHeading = owner.getByRole("heading", { name: "Create an outline from a snapshot", exact: true })
  await sourceHeading.waitFor()
  await owner.getByText("Original headings · Revision 1", { exact: true }).waitFor()
  const input = owner.getByLabel("Clause headings, one per line", { exact: true })
  assert.equal(await input.inputValue(), headers.join("\n"))
  const privateRoute = owner.url()
  assert.equal((await reader.request.get(privateRoute)).status(), 404)

  await owner.goto(ownerContract + "/versions")
  await owner.getByRole("link", { name: "Create a template outline from Extended headings", exact: true }).click()
  await sourceHeading.waitFor()
  await owner.getByText("Extended headings · Revision 4", { exact: true }).waitFor()
  const outlineForm = await owner.request.get(owner.url())
  assert.equal(outlineForm.status(), 200)
  const formSource = await outlineForm.text()
  assert(formSource.includes("Extended headings"))
  for (const privateValue of ["Internal body wording for the client only.", "Private installation client", "Synthetic currency detail",
    "Private source discussion", profile.legalName, profile.registeredAddress, schedule.name]) {
    assert(!formSource.includes(privateValue), privateValue)
  }
  await owner.getByText("Inputs to collect", { exact: true }).click()
  assert.equal(await owner.getByRole("checkbox", { name: "Other party", exact: true }).isChecked(), false)
  assert.equal(await owner.getByRole("checkbox", { name: "Currency", exact: true }).isChecked(), false)
  assert.equal(await input.inputValue(), "")
  const choices = owner.getByRole("checkbox", { name: /^\d[\d.]*\. / })
  assert.equal(await choices.count(), 41)
  for (let index = 0; index < 40; index++) await choices.nth(index).check()
  assert.equal(await choices.nth(40).isDisabled(), true)
  for (let index = 0; index < 40; index++) await choices.nth(index).uncheck()
  assert.equal(await choices.nth(40).isDisabled(), false)
  await owner.getByRole("checkbox", { name: "39.1.1. Optional section 41", exact: true }).check()
  await owner.getByRole("checkbox", { name: "39. Optional section 39", exact: true }).check()
  await owner.getByRole("checkbox", { name: "1. Service scope", exact: true }).check()
  await owner.getByRole("button", { name: "Use selected headings", exact: true }).click()
  assert.equal(await input.inputValue(), "Service scope\nOptional section 39\n  Optional section 41")
  await owner.getByText("Reusable clause wording", { exact: true }).click()
  assert.equal(await owner.getByRole("group", { name: "Reusable clause wording", exact: true }).getByLabel("1. Service scope", { exact: true }).inputValue(), "")
  const templateName = "Selected project outline"
  await owner.getByLabel("Template name", { exact: true }).fill(templateName)
  const saveOutline = owner.getByRole("button", { name: "Save template outline", exact: true })
  const invalidOutline = "General scope\nOptional section 39\n    Optional section 41"
  await input.fill(invalidOutline)
  await saveOutline.click()
  await owner.getByRole("alert").getByText(/without skipping a level/).waitFor()
  assert.equal(await input.inputValue(), invalidOutline)
  const editedOutline = "General scope\nOptional section 39\n  Optional section 41"
  await input.fill(editedOutline)
  await saveOutline.click()
  await owner.getByRole("heading", { name: templateName, exact: true }).waitFor()
  assert.deepEqual(await owner.locator(".template-preview ol > li").allTextContents(),
    ["1. General scope", "2. Optional section 39", "2.1. Optional section 41"])
  assert.equal(await previewInputs(owner).count(), 0)
  const nestedVersion = owner.url()
  const nestedTemplate = new URL(nestedVersion).searchParams.get("template")
  const nestedInput = { name: templateName, purpose: "", headings: ["General scope", "Optional section 39", "Optional section 41"],
    headingDepths: [0, 0, 1] }
  assert.equal((await createProjectTemplate(pool, scope, nestedTemplate, nestedInput)).version, 1)
  assert.equal(await createProjectTemplate(pool, scope, nestedTemplate, { ...nestedInput, headingDepths: [0, 0, 0] }), null)

  await owner.getByLabel("Contract title", { exact: true }).fill("Contract from nested template")
  await owner.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const nestedScope = { ...scope, contractId: new URL(owner.url()).pathname.split("/").at(-1) }
  const nested = await readContract(pool, nestedScope)
  const children = nested.draft.order
  assert.deepEqual(nested.draftingBrief, {})
  // Nothing around the source contract follows its headings into the new one.
  assert.equal((await readContract(pool, ownerScope)).companyProfileVersion, 1)
  assert.deepEqual([nested.revision, nested.companyProfileVersion], [1, null])
  assert.equal((await listContractNotes(pool, ownerScope)).length, 1)
  assert.deepEqual(await listContractNotes(pool, nestedScope), [])
  const nestedSnapshot = await nameContractSnapshot(pool, nestedScope, { id: randomUUID(), revision: 1, name: "From the outline" })
  assert.deepEqual((await readSnapshotScheduleRegister(pool, { ...nestedScope, snapshotId: nestedSnapshot.id })).links, [])
  assert(children.every(key => !longer.order.includes(key) && !nested.draft.clauses[key].content[0].content?.length))
  assert.equal(nested.draft.clauses[children[2]].attrs.parent, children[1])
  await owner.getByTestId("canvas").getByRole("heading", { name: "2.1. Optional section 41", exact: true }).waitFor()
  await owner.goto(nestedVersion)
  await owner.getByText("Edit as a new version", { exact: true }).click()
  const publicationInput = owner.locator(".template-preview").getByRole("textbox", { name: "Clause headings, one per line", exact: true })
  assert.equal(await publicationInput.inputValue(), editedOutline)
  await publicationInput.fill("General scope\n  Optional section 39\n    Optional section 41")
  await owner.getByRole("button", { name: "Publish new version", exact: true }).click()
  await owner.waitForURL(/version=2$/)
  assert.deepEqual(await owner.locator(".template-preview ol > li").allTextContents(),
    ["1. General scope", "1.1. Optional section 39", "1.1.1. Optional section 41"])
  assert.deepEqual((await readContract(pool, nestedScope)).draft, nested.draft)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await editor.request.get(library)).status(), 404)
  assert.equal(await createContractFromProjectTemplate(pool, { ...scope, contractId: randomUUID() }, title, source, law), null)
  assert.equal((await readContract(pool, ownerScope)).title, title)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
