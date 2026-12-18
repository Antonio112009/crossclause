// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectFolder, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { listProjects, readProjectSettings, renameProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (page, name) => page.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const projectName = "Archive fixture project"
  await owner.getByLabel("Project name").fill(projectName)
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: projectName, exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, actorId }
  const contractId = randomUUID()
  const contractScope = { ...scope, contractId }
  const contract = project + "/contracts/" + contractId
  const settings = project + "/settings"
  const title = "Synthetic archive contract"
  assert(await createContract(pool, contractScope, title))
  const initial = await readContract(pool, contractScope)
  const folder = await createProjectFolder(pool, scope, randomUUID(), null, "Archived fixture folder")
  assert(folder)
  const snapshot = await nameContractSnapshot(pool, contractScope, { id: randomUUID(), revision: 1, name: "Original terms" })
  assert(snapshot)
  const note = { id: randomUUID(), revision: 1, clause: initial.draft.order[0], reason: "note",
    body: "Synthetic internal archive note." }
  assert(await createClauseNote(pool, contractScope, note))
  assert(await setContractTag(pool, contractScope, "Retained label", true))

  await owner.goto(project + "/people")
  const colleague = { email: "editor@example.test", name: "Archive Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const [grant] = await listProjectAccess(pool, scope)
  const editorScope = { ...contractScope, actorId: grant.id }
  assert.equal(await setProjectArchived(pool, editorScope, 1, true), "unavailable")
  await editor.goto(contract)
  const canvas = editor.getByTestId("canvas")
  await canvas.locator(".tiptap[contenteditable=true]").waitFor()
  await editor.route(contract, route => {
    const request = route.request()
    return request.method() === "POST" && request.headers()["next-action"] ? route.abort("connectionreset") : route.continue()
  })
  const localWording = "Local wording retained when the project is archived."
  await canvas.locator(".clause-body p").first().click()
  await editor.keyboard.insertText(localWording)
  await editor.getByRole("status").filter({ hasText: /^Could not save$/ }).waitFor()

  await owner.goto(organisation)
  const activity = owner.getByRole("region", { name: "Recent document activity", exact: true })
  await activity.getByRole("link", { name: new RegExp(title) }).waitFor()
  await owner.goto(settings)
  await button(owner, "Archive project").click()
  await owner.getByRole("status").filter({ hasText: "Archived · Read only" }).waitFor()
  await canvas.locator(".tiptap[contenteditable=false]").waitFor()
  assert.equal(editor.url(), contract)
  await canvas.getByText(localWording, { exact: true }).waitFor()
  assert.equal((await readProjectSettings(pool, scope)).version, 2)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal(await setProjectArchived(pool, scope, 1, false), "conflict")
  assert.equal(await renameProject(pool, scope, 2, "Unwanted archive rename"), "unavailable")
  assert(!(await listProjects(pool, scope)).some(item => item.id === projectId))
  assert((await listProjects(pool, scope, true)).some(item => item.id === projectId))

  await owner.goto(organisation)
  await activity.getByText("No saved document activity.", { exact: true }).waitFor()
  assert.equal(await owner.getByRole("region", { name: "Projects", exact: true }).getByRole("link", { name: projectName }).count(), 0)
  await owner.getByText("Archived projects", { exact: true }).click()
  await owner.getByRole("link", { name: projectName, exact: true }).click()
  await owner.waitForURL(project)
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: "New contract", exact: true }).count(), 0)
  await owner.goto(organisation + "/search")
  await owner.getByLabel("Words or quoted phrase").fill(title)
  await button(owner, "Search").click()
  await owner.getByText(/^No matches/).waitFor()

  assert.deepEqual(await saveContract(pool, editorScope, {
    requestId: randomUUID(), base: 1, draft: initial.draft,
  }), { status: "unavailable" })
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: folder.id, version: 1 }), "unavailable")
  assert.equal(await createClauseNote(pool, contractScope, { ...note, id: randomUUID() }), null)
  assert.equal(await setContractTag(pool, contractScope, "Rejected label", true), false)
  await assert.rejects(withOrganisationWrite(pool, editorScope, client => client.query(`
    INSERT INTO crossclause.contract_tag (organisation_id, project_id, contract_id, label)
    VALUES ($1, $2, $3, $4)
  `, [organisationId, projectId, contractId, "Rejected database write"])), { code: "42501" })
  await owner.goto(contract + "/notes")
  await owner.getByText(note.body, { exact: true }).waitFor()
  assert.equal(await button(owner, "Add note").count(), 0)
  const word = await editor.request.get(`${contract}/versions/${snapshot.id}/print/word`)
  assert.equal(word.status(), 200)
  assert.match(word.headers()["content-disposition"], /revision-1\.docx/)

  await owner.goto(settings)
  await button(owner, "Restore project").click()
  await owner.getByRole("status").filter({ hasText: /^Active$/ }).waitFor()
  await canvas.locator(".tiptap[contenteditable=true]").waitFor()
  assert.equal((await readProjectSettings(pool, scope)).version, 3)
  assert.equal((await readProjectSettings(pool, scope)).archivedAt, null)
  assert.deepEqual(await readContract(pool, contractScope), initial)
  await canvas.getByText(localWording, { exact: true }).waitFor()
  await editor.unroute(contract)
  await button(editor, "Retry").click()
  await editor.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const reopened = await readContract(pool, contractScope)
  assert.equal(reopened.revision, 2)
  assert.equal(reopened.draft.clauses[reopened.draft.order[0]].content[0].content[0].text, localWording)
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: folder.id, version: 1 }), "saved")
  await owner.goto(`${project}/folders?folder=${folder.id}`)
  await owner.getByRole("link", { name: title, exact: true }).getByText("Retained label", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
