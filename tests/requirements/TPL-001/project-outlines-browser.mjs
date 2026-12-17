// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContractFromProjectTemplate, readContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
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
  await owner.goto(project + "/contracts/new")
  await owner.getByRole("link", { name: /Starter template/ }).click()
  await owner.getByRole("link", { name: "Project templates", exact: true }).click()
  await owner.getByText("No project templates yet.", { exact: true }).waitFor()
  await owner.getByText("Create a template outline", { exact: true }).click()
  await owner.getByLabel("Template name", { exact: true }).fill(outline)
  await owner.getByLabel("Purpose", { exact: true }).fill(purpose)
  await owner.getByLabel("Clause headings, one per line", { exact: true }).fill(headers.join("\n"))
  await owner.getByRole("button", { name: "Save template outline", exact: true }).click()
  await owner.waitForURL(/\/templates\/project\?template=[a-f0-9-]+$/)
  const templateUrl = owner.url()
  const id = new URL(templateUrl).searchParams.get("template")
  const source = { id, version: 1 }
  await owner.getByRole("heading", { name: outline, exact: true }).waitFor()
  await owner.getByText(purpose, { exact: true }).waitFor()
  assert.deepEqual(await owner.locator(".template-preview ol > li").allTextContents(), headers)

  const title = "Synthetic installation agreement"
  const law = { code: "SC", customName: null }
  await owner.getByLabel("Contract title", { exact: true }).fill(title)
  await owner.getByLabel("Governing law", { exact: true }).selectOption(law.code)
  await owner.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const ownerScope = { ...scope, contractId: new URL(owner.url()).pathname.split("/").at(-1) }
  const stored = await readContract(pool, ownerScope)
  assert.equal(stored.revision, 1)
  assert.deepEqual(stored.governingLaw, law)
  assert.deepEqual(stored.draft.order.map(key => stored.draft.clauses[key].attrs.title), headers)
  assert(stored.draft.order.every(key => !stored.draft.clauses[key].content[0].content?.length))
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
  await editor.goto(templateUrl)
  await editor.getByRole("heading", { name: outline, exact: true }).waitFor()
  await editor.getByLabel("Contract title", { exact: true }).fill("Second installation agreement")
  await editor.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await editor.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const copied = await readContract(pool, { ...scope, contractId: new URL(editor.url()).pathname.split("/").at(-1) })
  assert.deepEqual(copied.draft.order.map(key => copied.draft.clauses[key].attrs.title), headers)
  assert(copied.draft.order.every(key => !stored.draft.order.includes(key)))

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await editor.request.get(library)).status(), 404)
  assert.equal(await createContractFromProjectTemplate(pool, { ...scope, contractId: randomUUID() }, title, source, law), null)
  assert.equal((await readContract(pool, ownerScope)).title, title)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
