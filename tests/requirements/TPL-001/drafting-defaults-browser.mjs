// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractDraftingBrief, createContract, createContractFromProjectTemplate, duplicateContractSnapshot, readContract } from "../../../src/server/contracts.ts"
import { createProjectTemplate, publishProjectTemplateVersion } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)

  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2],
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Drafting defaults project"))
  const project = workspace + "/projects/" + scope.projectId
  const library = project + "/templates/project"
  await owner.goto(library)
  await owner.getByText("Create a template outline", { exact: true }).click()
  const name = "Synthetic services outline"
  const first = { transactionType: "Synthetic maintenance transaction", ourRole: "Synthetic service provider" }
  await owner.getByLabel("Template name", { exact: true }).fill(name)
  await owner.getByLabel("Default transaction type", { exact: true }).fill("  " + first.transactionType + " ")
  await owner.getByLabel("Default role for our party", { exact: true }).fill(first.ourRole)
  await owner.getByLabel("Clause headings, one per line", { exact: true }).fill("Scope")
  await owner.getByRole("button", { name: "Save template outline", exact: true }).click()
  await owner.waitForURL(/\/templates\/project\?template=[a-f0-9-]+$/)
  const id = new URL(owner.url()).searchParams.get("template")
  const source = { id, version: 1 }
  const preview = owner.getByRole("region", { name: "Drafting defaults", exact: true })
  await preview.getByText(first.transactionType, { exact: true }).waitFor()
  await preview.getByText(first.ourRole, { exact: true }).waitFor()
  const outline = { name, purpose: "", headings: ["Scope"], requiredFields: [], draftingDefaults: first }
  assert.deepEqual((await createProjectTemplate(pool, scope, id, outline))?.draftingDefaults, first)
  assert.equal(await createProjectTemplate(pool, scope, id, { ...outline, draftingDefaults: { ourRole: "Other role" } }), null)
  assert.equal(await createProjectTemplate(pool, scope, randomUUID(), { ...outline, draftingDefaults: { otherParty: "Private client" } }), null)

  const title = "Synthetic maintenance agreement"
  await owner.getByLabel("Contract title", { exact: true }).fill(title)
  await owner.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const contractScope = { ...scope, contractId: new URL(contract).pathname.split("/").at(-1) }
  const created = await readContract(pool, contractScope)
  assert.deepEqual(created.draftingBrief, first)
  assert.equal(created.draft.clauses[created.draft.order[0]].content[0].content?.length ?? 0, 0)
  assert.equal((await createContractFromProjectTemplate(pool, contractScope, title, source, null))?.id, contractScope.contractId)
  assert.equal((await readContract(pool, contractScope)).revision, 1)
  await owner.goto(contract + "/settings")
  assert.equal(await owner.getByLabel("Transaction type", { exact: true }).inputValue(), first.transactionType)
  assert.equal(await owner.getByLabel("Our party’s role", { exact: true }).inputValue(), first.ourRole)

  const snapshot = await nameContractSnapshot(pool, contractScope, { id: randomUUID(), revision: 1, name: "Initial draft" })
  assert(snapshot)
  const clientCopy = await owner.request.get(contract + "/versions/" + snapshot.id + "/print/content")
  assert.equal(clientCopy.status(), 200)
  const content = await clientCopy.text()
  for (const value of Object.values(first)) assert(!content.includes(value))

  const copiedId = randomUUID()
  assert(await duplicateContractSnapshot(pool, contractScope, { snapshotId: snapshot.id, copyId: copiedId, title: "Independent copy" }))
  assert.deepEqual((await readContract(pool, { ...scope, contractId: copiedId })).draftingBrief, {})
  const blank = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, blank, "Standalone agreement"))
  assert.deepEqual((await readContract(pool, blank)).draftingBrief, {})

  await owner.goto(library + "?contract=" + contractScope.contractId + "&snapshot=" + snapshot.id)
  assert.equal(await owner.getByLabel("Default transaction type", { exact: true }).inputValue(), "")
  assert.equal(await owner.getByLabel("Default role for our party", { exact: true }).inputValue(), "")

  const versionUrl = version => library + "?template=" + id + "&version=" + version
  await owner.goto(versionUrl(1))
  await owner.getByText("Edit as a new version", { exact: true }).click()
  const edit = owner.locator(".template-preview")
  const role = edit.getByLabel("Default role for our party", { exact: true })
  assert.equal(await role.inputValue(), first.ourRole)
  await role.fill("")
  await edit.getByRole("button", { name: "Publish new version", exact: true }).click()
  await owner.waitForURL(versionUrl(2))
  await preview.getByText(first.transactionType, { exact: true }).waitFor()
  assert.equal(await preview.getByText(first.ourRole, { exact: true }).count(), 0)
  await owner.goto(versionUrl(1))
  await preview.getByText(first.ourRole, { exact: true }).waitFor()

  const second = { ...scope, contractId: randomUUID() }
  assert(await createContractFromProjectTemplate(pool, second, "Newer agreement", { id, version: 2 }, null))
  assert.deepEqual((await readContract(pool, second)).draftingBrief, { transactionType: first.transactionType })
  const newBrief = { transactionType: "Contract-specific transaction" }
  const updated = await changeContractDraftingBrief(pool, contractScope, { base: 1, requestId: randomUUID(), brief: newBrief })
  assert.equal(updated.status, "saved")
  assert.deepEqual((await readContract(pool, contractScope)).draftingBrief, newBrief)
  assert.deepEqual((await readContract(pool, contractScope, 1)).draftingBrief, first)

  const publication = { requestId: randomUUID(), availabilityVersion: 0, outline: { ...outline, draftingDefaults: {} } }
  assert.equal(await publishProjectTemplateVersion(pool, scope, { id, version: 2 }, publication), 3)
  assert.equal(await publishProjectTemplateVersion(pool, scope, { id, version: 2 }, publication), 3)
  assert.equal(await publishProjectTemplateVersion(pool, scope, { id, version: 2 }, { ...publication, outline }), "conflict")

  await owner.goto(project + "/people")
  const colleague = { email: "reader@example.test", name: "Template Reader", role: "reader", password }
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  assert.equal((await reader.request.get(versionUrl(1))).status(), 404)
  assert.equal((await reader.request.get(contract + "/settings")).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
