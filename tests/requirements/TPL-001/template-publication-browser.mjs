// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { projectTemplateOutlineText } from "../../../src/lib/project-template-outlines.ts"
import { createContractFromProjectTemplate, readContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import {
  createProjectTemplate, listProjectTemplates, publishProjectTemplateVersion, setProjectTemplateAvailability,
} from "../../../src/server/project-templates.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })
const panel = (page, name) => page.getByRole("region", { name, exact: true })
const clauseHeadings = contract => contract.draft.order.map(id => contract.draft.clauses[id].attrs.title)

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], projectId: randomUUID(),
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
  }
  const foreignProject = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Template publication project"))
  assert(await createProject(pool, foreignProject, foreignProject.projectId, "Another template project"))
  const project = workspace + "/projects/" + scope.projectId
  const library = project + "/templates/project"
  const firstOutline = {
    name: "Original installation outline", purpose: "Notes for the original installation agreement.",
    headings: ["Installation scope", "Payment terms"], requiredFields: ["otherParty", "paymentCurrency"],
  }
  const secondOutline = {
    name: "Revised installation outline", purpose: "Adds a period for the client to review the installation.",
    headings: ["Installation scope", "Client inspection", "Payment terms", "Payment terms"], headingDepths: [0, 1, 0, 0],
    requiredFields: ["ourParty", "otherParty"],
    clauseTexts: ["", "Inspect within [[Days]].\nSend a written report.", "Payment is [[Price]].", "Pay by bank transfer."],
  }
  const id = randomUUID()
  assert(await createProjectTemplate(pool, scope, id, firstOutline))
  const versionUrl = version => library + "?template=" + id + "&version=" + version
  const originalScope = { ...scope, contractId: randomUUID() }
  assert(await createContractFromProjectTemplate(pool, originalScope, "Original installation agreement", { id, version: 1 }, null))
  const original = await readContract(pool, originalScope)
  for (const [page, role] of [[editor, "editor"], [reader, "reader"]]) {
    const colleague = { email: "publication-" + role + "@example.test", name: "Publication " + role, role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  const grants = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: grants.find(row => row.email === "publication-editor@example.test").id }
  const readerScope = { ...scope, actorId: grants.find(row => row.email === "publication-reader@example.test").id }
  assert.equal((await reader.request.get(versionUrl(1))).status(), 404)

  for (const page of [owner, editor]) {
    await page.goto(versionUrl(1))
    await panel(page, firstOutline.name).getByText("Edit as a new version", { exact: true }).click()
  }
  const staleEditor = panel(owner, firstOutline.name)
  const activeEditor = panel(editor, firstOutline.name)
  await staleEditor.getByLabel("Template name", { exact: true }).fill("Conflicting installation outline")
  assert.equal(await activeEditor.getByLabel("Template name", { exact: true }).inputValue(), firstOutline.name)
  assert.equal(await activeEditor.getByLabel("Purpose", { exact: true }).inputValue(), firstOutline.purpose)
  assert.equal(await activeEditor.getByLabel("Clause headings, one per line", { exact: true }).inputValue(), firstOutline.headings.join("\n"))
  await activeEditor.locator("summary").getByText("Inputs to collect", { exact: true }).click()
  assert.equal(await activeEditor.getByRole("checkbox", { name: "Currency", exact: true }).isChecked(), true)
  assert.equal(await activeEditor.getByRole("checkbox", { name: "Other party", exact: true }).isChecked(), true)
  await activeEditor.getByRole("checkbox", { name: "Currency", exact: true }).uncheck()
  await activeEditor.getByRole("checkbox", { name: "Our party", exact: true }).check()
  await activeEditor.getByLabel("Template name", { exact: true }).fill(secondOutline.name)
  await activeEditor.getByLabel("Purpose", { exact: true }).fill(secondOutline.purpose)
  const headingsInput = activeEditor.getByLabel("Clause headings, one per line", { exact: true })
  await headingsInput.fill(projectTemplateOutlineText(secondOutline))
  await activeEditor.getByText("Reusable clause wording", { exact: true }).click()
  const wordingFields = activeEditor.getByRole("group", { name: "Reusable clause wording", exact: true })
  const inspection = wordingFields.getByLabel("1.1. Client inspection", { exact: true })
  await inspection.fill(secondOutline.clauseTexts[1])
  await wordingFields.getByLabel("2. Payment terms", { exact: true }).fill(secondOutline.clauseTexts[2])
  await wordingFields.getByLabel("3. Payment terms", { exact: true }).fill(secondOutline.clauseTexts[3])
  await headingsInput.fill(projectTemplateOutlineText(secondOutline).replace("Client inspection", "Site inspection"))
  await activeEditor.getByRole("status").getByText(/Wording for changed headings will be left out/).waitFor()
  assert.equal(await wordingFields.getByLabel("1.1. Site inspection", { exact: true }).inputValue(), "")
  await headingsInput.fill(projectTemplateOutlineText(secondOutline))
  assert.equal(await inspection.inputValue(), secondOutline.clauseTexts[1])
  await button(activeEditor, "Preview outline").click()
  const draftPreview = panel(activeEditor, "Unpublished outline preview")
  await draftPreview.getByText(secondOutline.name, { exact: true }).waitFor()
  await draftPreview.getByText(secondOutline.purpose, { exact: true }).waitFor()
  const proposedRows = draftPreview.locator("ol > li")
  assert.equal(await proposedRows.count(), secondOutline.headings.length)
  for (let index = 1; index < secondOutline.headings.length; index++) {
    assert.equal(await proposedRows.nth(index).locator("p").textContent(), secondOutline.clauseTexts[index])
  }
  const reviewedHeadings = await proposedRows.allTextContents()
  assert.equal(editor.url(), versionUrl(1))
  assert.deepEqual((await listProjectTemplates(pool, scope)).map(template => template.version), [1])
  await button(activeEditor, "Publish new version").click()
  await editor.waitForURL(versionUrl(2))
  const published = panel(editor, secondOutline.name)
  await published.getByText("Version 2", { exact: true }).waitFor()
  const wordingRows = published.locator("ol > li")
  assert.deepEqual(await wordingRows.allTextContents(), reviewedHeadings)
  assert.equal(await wordingRows.nth(0).textContent(), "1. " + secondOutline.headings[0])
  for (const [index, wording] of secondOutline.clauseTexts.entries()) {
    if (wording) assert.equal(await wordingRows.nth(index).locator("p").textContent(), wording)
  }
  await button(staleEditor, "Publish new version").click()
  await owner.getByRole("alert").getByText(/The template or its availability changed/).waitFor()
  assert.equal(await staleEditor.getByLabel("Template name", { exact: true }).inputValue(), "Conflicting installation outline")

  for (const url of [library, library + "?template=" + id]) {
    await owner.goto(url)
    await panel(owner, secondOutline.name).getByText("Version 2", { exact: true }).waitFor()
  }
  const sidebar = owner.getByRole("navigation", { name: "Project template list", exact: true })
  await sidebar.getByRole("link", { name: firstOutline.name + " · Version 1", exact: true }).click()
  await owner.waitForURL(versionUrl(1))
  assert.deepEqual(await panel(owner, firstOutline.name).locator("ol > li").allTextContents(), firstOutline.headings)
  assert.equal(await panel(owner, firstOutline.name).getByText("Edit as a new version", { exact: true }).count(), 0)
  await button(panel(owner, firstOutline.name), "Create from this outline").waitFor()

  await published.getByLabel("Contract title", { exact: true }).fill("Agreement from revised outline")
  await button(published, "Create from this outline").click()
  await editor.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const secondContract = { ...scope, contractId: new URL(editor.url()).pathname.split("/").at(-1) }
  const revision = await readContract(pool, secondContract)
  assert.deepEqual(clauseHeadings(revision), secondOutline.headings)
  const [parent, child] = revision.draft.order
  assert.equal(revision.draft.clauses[child].attrs.parent, parent)
  for (const [index, clauseId] of revision.draft.order.entries()) {
    assert(!original.draft.order.includes(clauseId))
    const paragraphs = revision.draft.clauses[clauseId].content
    assert(paragraphs.every(paragraph => paragraph.type === "paragraph"))
    assert.deepEqual(paragraphs.map(paragraph => paragraph.content?.[0]?.text ?? ""), secondOutline.clauseTexts[index].split("\n"))
  }
  await editor.getByTestId("canvas").getByText("Inspect within [[Days]].", { exact: true }).waitFor()
  await editor.getByTestId("canvas").getByText("Send a written report.", { exact: true }).waitFor()
  assert.deepEqual((await readContract(pool, originalScope)).draft, original.draft)
  const provenance = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT project_template_id AS id, project_template_version AS version FROM crossclause.contract WHERE contract_id IN ($1, $2) ORDER BY version",
    [originalScope.contractId, secondContract.contractId],
  ))
  assert.deepEqual(provenance.rows, [{ id, version: 1 }, { id, version: 2 }])

  const recorded = await withOrganisationRead(pool, scope, client => client.query(
    'SELECT created_by AS author, publication_request_id AS "requestId" FROM crossclause.project_template WHERE template_id = $1 AND version = 2',
    [id],
  ))
  const [{ requestId, author }] = recorded.rows
  assert.equal(author, editorScope.actorId)
  const attempt = { requestId, availabilityVersion: 0, outline: secondOutline }
  assert.equal(await publishProjectTemplateVersion(pool, editorScope, { id, version: 1 }, attempt), 2)
  assert.equal(await publishProjectTemplateVersion(pool, scope, { id, version: 1 }, attempt), "conflict")
  assert.equal(await publishProjectTemplateVersion(pool, editorScope, { id, version: 1 },
    { ...attempt, outline: { ...secondOutline, clauseTexts: ["", "Changed retry", "", ""] } }), "conflict")
  assert.equal(await publishProjectTemplateVersion(pool, readerScope, { id, version: 2 }, { ...attempt, requestId: randomUUID() }), "unavailable")
  assert.equal(await publishProjectTemplateVersion(pool, foreignProject, { id, version: 2 },
    { ...attempt, requestId: randomUUID() }), "unavailable")

  await assert.rejects(withOrganisationWrite(pool, editorScope, client => client.query(
    'INSERT INTO crossclause.project_template (organisation_id, project_id, template_id, version, name, purpose, headings, created_by, publication_request_id) ' +
    "VALUES ($1, $2, $3, 5, 'Skipped version', '', ARRAY['Scope'], $4, $5)",
    [scope.organisationId, scope.projectId, id, editorScope.actorId, randomUUID()],
  )), { code: "23503" })
  const results = await Promise.all([scope, editorScope].map((actor, index) =>
    publishProjectTemplateVersion(pool, actor, { id, version: 2 }, {
      ...attempt, requestId: randomUUID(), outline: { ...secondOutline, name: "Concurrent publication " + index },
    })))
  assert.equal(results.filter(result => result === 3).length, 1)
  assert.equal(results.filter(result => result === "conflict").length, 1)
  assert.deepEqual((await listProjectTemplates(pool, scope)).map(item => item.version).sort(), [1, 2, 3])

  assert.equal(await setProjectTemplateAvailability(pool, scope, { id, version: 3 },
    { base: 0, requestId: randomUUID(), withdrawn: true }), "saved")
  await editor.goto(library + "?template=" + id)
  await panel(editor, secondOutline.name).getByText("Version 2", { exact: true }).waitFor()
  assert.equal(await panel(editor, secondOutline.name).getByText("Edit as a new version", { exact: true }).count(), 0)
  assert.equal(await publishProjectTemplateVersion(pool, editorScope, { id, version: 3 },
    { ...attempt, requestId: randomUUID() }), "conflict")
  assert.equal(await setProjectTemplateAvailability(pool, scope, { id, version: 3 },
    { base: 1, requestId: randomUUID(), withdrawn: false }), "saved")
  assert.equal(await publishProjectTemplateVersion(pool, editorScope, { id, version: 3 },
    { ...attempt, requestId: randomUUID() }), "conflict")
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal(await publishProjectTemplateVersion(pool, editorScope, { id, version: 3 },
    { ...attempt, availabilityVersion: 2, requestId: randomUUID() }), "unavailable")
  assert.equal((await editor.request.get(versionUrl(3))).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
