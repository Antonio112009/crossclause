// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { draftTextVariables } from "../../../src/lib/text-variables.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, renameOrganisationClient, unlinkProjectClient } from "../../../src/server/clients.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { placeCaretAtEnd } from "../../browser/caret.mjs"
import { chooseInsert } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const orgUrl = owner.url()
  const organisation = {
    organisationId: new URL(orgUrl).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
  }
  const scope = { ...organisation, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...organisation, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, organisation, scope.projectId, "Client agreement project"))
  assert(await createProject(pool, organisation, other.projectId, "Separate client project"))
  assert(await createContract(pool, scope, "Synthetic client agreement"))
  assert(await createContract(pool, other, "Separate agreement"))
  const projectUrl = `${orgUrl}/projects/${scope.projectId}`
  const contractUrl = `${projectUrl}/contracts/${scope.contractId}`
  const options = contractUrl + "/settings/project-client-names"
  const otherOptions = `${orgUrl}/projects/${other.projectId}/contracts/${other.contractId}/settings/project-client-names`
  await owner.goto(projectUrl + "/people")
  for (const [page, role] of [[editor, "editor"], [reader, "reader"]]) {
    const colleague = { role, name: `Client name ${role}`, email: `client-name-${role}@example.test`, password }
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }

  const originalName = "Example Engineering Limited"
  const renamed = "Example Engineering and Design Limited"
  const client = await createOrganisationClient(pool, organisation, randomUUID(), originalName)
  const privateClient = await createOrganisationClient(pool, organisation, randomUUID(), "Separate private client")
  assert(client && privateClient)
  assert(await linkProjectClient(pool, scope, client.id))
  assert(await linkProjectClient(pool, other, privateClient.id))
  assert.equal((await reader.request.get(options)).status(), 404)
  assert.equal((await editor.request.get(otherOptions)).status(), 404)
  assert.equal((await owner.request.get(options.replace(scope.contractId, other.contractId))).status(), 404)
  const accessible = await editor.request.get(options)
  assert.equal(accessible.status(), 200)
  assert.equal(accessible.headers()["cache-control"], "private, no-store")
  assert.deepEqual(await accessible.json(), [{ id: client.id, value: originalName, version: 1 }])
  assert.deepEqual(await (await owner.request.get(options)).json(), [{ id: client.id, value: originalName, version: 1 }])

  await editor.goto(contractUrl)
  const canvas = editor.getByTestId("canvas")
  const openVariable = async () => {
    await placeCaretAtEnd(canvas.locator(".tiptap p").first())
    await chooseInsert(editor, "Text variable")
  }
  const dialog = editor.getByRole("dialog", { name: "Insert text variable", exact: true })
  const load = button(dialog, "Load project client names")
  const selection = dialog.getByLabel("Project client name", { exact: true })
  const variable = canvas.locator(".contract-text-variable")
  const savedIndicator = editor.getByRole("status").filter({ hasText: /^Saved.*UTC/ })

  await openVariable()
  await dialog.getByLabel("Variable name", { exact: true }).fill("Customer name")
  await editor.route(options, route => route.fulfill({ status: 503 }), { times: 1 })
  await load.click()
  await dialog.getByRole("alert").getByText(/Could not load client names/).waitFor()
  const text = dialog.getByLabel("Text value", { exact: true })
  assert(await text.isEditable())
  await load.click()
  await selection.selectOption({ label: `${originalName} · Client version 1` })
  assert.equal(await text.inputValue(), originalName)
  assert.equal((await readContract(pool, scope)).revision, 1)
  await button(dialog, "Insert variable").click()
  await variable.filter({ hasText: originalName }).waitFor()
  await savedIndicator.waitFor()

  const firstSave = await readContract(pool, scope)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: firstSave.revision, name: "Original customer wording" })
  assert(snapshot)
  assert.equal(await renameOrganisationClient(pool, organisation, {
    clientId: client.id, requestId: randomUUID(), base: 1, name: renamed,
  }), "saved")
  await editor.reload()
  await variable.filter({ hasText: originalName }).waitFor()
  await openVariable()
  await dialog.getByLabel("Variable", { exact: true }).selectOption({ label: "Customer name" })
  await load.click()
  await selection.selectOption({ label: `${renamed} · Client version 2` })
  await dialog.getByText(`Selected source · ${renamed} · Client version 2`, { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, firstSave.revision)
  await button(dialog, "Update all uses").click()
  await variable.filter({ hasText: /^Example Engineering and Design Limited$/ }).waitFor()
  await savedIndicator.waitFor()
  const current = await readContract(pool, scope)
  assert.equal(current.revision, firstSave.revision + 1)
  assert.deepEqual([...draftTextVariables(current.draft).values()].map(field => field.value), [renamed])

  const print = await owner.request.get(`${contractUrl}/versions/${snapshot.id}/print/content`)
  assert.equal(print.status(), 200)
  const html = await print.text()
  assert(html.includes(originalName) && !html.includes(renamed))
  const [link] = await listProjectClientLinks(pool, scope)
  assert(await unlinkProjectClient(pool, scope, client.id, randomUUID(), link.associationId))
  assert.deepEqual(await (await editor.request.get(options)).json(), [])
  await openVariable()
  await load.click()
  await dialog.getByText("No linked client names are available in this project.", { exact: true }).waitFor()
  assert(await text.isEditable())
  await dialog.press("Escape")
  await variable.filter({ hasText: /^Example Engineering and Design Limited$/ }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, current.revision)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await editor.request.get(options)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
