// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContractFromProjectTemplate, readContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { createProjectTemplate, setProjectTemplateAvailability } from "../../../src/server/project-templates.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (root, name) => root.getByRole("button", { name, exact: true })

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const staleOwner = await ownerContext.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, staleOwner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], projectId: randomUUID(), actorId }
  assert(await createProject(pool, scope, scope.projectId, "Fictional template project"))
  const project = `${organisation}/projects/${scope.projectId}`
  const library = `${project}/templates/project`
  const chooser = `${project}/contracts/new`
  await owner.goto(project + "/people")
  const colleague = { email: "template-availability-editor@example.test", name: "Template Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const grant = (await listProjectAccess(pool, scope)).find(row => row.email === colleague.email)
  assert(grant)
  const editorScope = { ...scope, actorId: grant.id }

  const title = "Synthetic reusable outline"
  const storedTemplate = await createProjectTemplate(pool, scope, randomUUID(), { name: title, purpose: "Fictional use",
    headings: ["Original scope", "Original payment"] })
  assert(storedTemplate)
  const source = { id: storedTemplate.id, version: storedTemplate.version }
  const existing = { ...editorScope, contractId: randomUUID() }
  const existingTitle = "Existing fictional template draft"
  assert.equal((await createContractFromProjectTemplate(pool, existing, existingTitle, source, null))?.id, existing.contractId)
  const before = await readContract(pool, existing, 1)
  assert(before)
  const query = new URLSearchParams({ template: source.id, version: String(source.version) })
  const active = `${library}?${query}`
  const management = active + "&manage=withdrawn"
  const search = async () => {
    await staleOwner.goto(organisation + "/search")
    await staleOwner.getByLabel("Words or quoted phrase", { exact: true }).fill('"fictional use"')
    await button(staleOwner, "Search").click()
  }
  const templateMatch = staleOwner.getByRole("region", { name: "Project templates", exact: true })
    .getByRole("link", { name: /^Synthetic reusable outline/ })
  await search()
  await templateMatch.waitFor()

  await editor.goto(chooser)
  const recent = editor.getByRole("region", { name: "Recently used templates", exact: true })
  const shortcut = recent.getByRole("link", { name: /^Synthetic reusable outline/ })
  await shortcut.waitFor()
  assert.equal(new URL(await shortcut.getAttribute("href"), origin).href, active)
  await shortcut.click()
  const oldForm = editor.getByRole("region", { name: title, exact: true })
  await oldForm.getByLabel("Contract title", { exact: true }).fill("Stale outline form")
  assert.equal(await button(oldForm, "Withdraw this version").count(), 0)
  assert.equal(await setProjectTemplateAvailability(pool, editorScope, source, { base: 0, requestId: randomUUID(), withdrawn: true }), "unavailable")

  await owner.goto(active)
  await staleOwner.goto(active)
  await button(owner, "Withdraw this version").click()
  await owner.waitForURL(management)
  await owner.getByRole("status").getByText(/This template version is withdrawn/).waitFor()
  await owner.getByRole("region", { name: "Withdrawn versions" }).getByRole("link", { name: title + " · Version 1" }).waitFor()
  assert.equal(await button(owner, "Create from this outline").count(), 0)
  await button(staleOwner, "Withdraw this version").click()
  await staleOwner.getByRole("alert").getByText("Availability changed. Reopen the template before trying again.", { exact: true }).waitFor()
  await search()
  await staleOwner.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  assert.equal(await templateMatch.count(), 0)

  assert.equal((await editor.request.get(active)).status(), 404)
  assert.equal((await editor.request.get(management)).status(), 404)
  await button(oldForm, "Create from this outline").click()
  await oldForm.getByRole("alert").getByText(/Reopen the project templates/).waitFor()
  assert.equal(await createContractFromProjectTemplate(pool, { ...editorScope, contractId: randomUUID() }, "A fresh stale request", source, null), null)
  assert.equal((await createContractFromProjectTemplate(pool, existing, existingTitle, source, null))?.id, existing.contractId)
  assert.deepEqual((await readContract(pool, existing, 1)).draft, before.draft)
  await editor.goto(chooser)
  assert.equal(await recent.count(), 0)

  await button(owner, "Restore this version").click()
  await owner.waitForURL(active)
  await search()
  await templateMatch.waitFor()
  await button(owner, "Create from this outline").waitFor()
  await editor.goto(chooser)
  await shortcut.waitFor()
  assert(await createContractFromProjectTemplate(pool, { ...editorScope, contractId: randomUUID() }, "After restoration", source, null))
  const history = await withOrganisationRead(pool, scope, client => client.query(`
    SELECT availability_version AS version, recorded_by AS actor, recorded_at AS time, request_id AS "requestId"
    FROM crossclause.project_template_availability_event
    WHERE organisation_id = $1 AND project_id = $2 AND template_id = $3 AND template_version = $4
    ORDER BY availability_version
  `, [scope.organisationId, scope.projectId, source.id, source.version]))
  assert.deepEqual(history.rows.map(({ version, actor }) => ({ version, actor })), [{ version: 1, actor: actorId }, { version: 2, actor: actorId }])
  assert(history.rows[0].time <= history.rows[1].time)
  const requestId = history.rows[0].requestId
  assert.equal(await setProjectTemplateAvailability(pool, scope, source, { base: 0, requestId, withdrawn: true }), "saved")
  assert.equal(await setProjectTemplateAvailability(pool, scope, source, { base: 0, requestId, withdrawn: false }), "conflict")
  await editor.goto(chooser)
  await shortcut.waitFor()
  await assert.rejects(pool.query("DELETE FROM crossclause.project_template_availability_event"), { code: "42501" })
} finally {
  await Promise.all([browser.close(), pool.end()])
}
