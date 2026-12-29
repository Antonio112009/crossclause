// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listContractEditGroups } from "../../../src/server/contract-edit-history.ts"
import { listContractSnapshots, restoreContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { applyHistoricalUndo } from "../../../src/server/historical-undo.ts"
import { createContract, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const addWording = (draft, clause, text) => draft.clauses[clause].content.push({
  type: "paragraph", content: [{ type: "text", text }],
})

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const history = await ownerContext.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor, history]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Grouped edit project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Grouped edit project", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const contractId = randomUUID()
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Grouped edit agreement", { id: "sow", version: 1 }))
  const contract = project + "/contracts/" + contractId
  const versions = contract + "/versions"
  await owner.goto(contract)
  const [first, second] = (await readContract(pool, scope)).draft.order

  const person = { email: "grouped-history-editor@example.test", name: "Synthetic group editor", role: "editor", password }
  await history.goto(project + "/people")
  await registerColleague(history, editor, person)
  await enrolFirstSession(editor, { origin, ...person })

  async function saveWording(page, clause, text, revision) {
    await page.getByTestId("canvas").locator('[data-clause="' + clause + '"] .clause-body p').first().click()
    await page.keyboard.press("Home")
    const request = page.waitForResponse(response => response.request().method() === "POST" && response.url() === contract)
    await page.keyboard.insertText(text)
    assert((await request).ok())
    await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
    assert.equal((await readContract(pool, scope)).revision, revision)
  }

  await saveWording(owner, first, "First saved wording. ", 2)
  await saveWording(owner, first, "Second saved wording. ", 3)
  await saveWording(owner, second, "Another clause. ", 4)
  await saveWording(owner, first, "After the clause switch. ", 5)
  await saveWording(owner, first, "After the checkpoint. ", 6)
  assert.deepEqual((await listContractEditGroups(pool, scope)).groups.map(group =>
    [group.firstRevision, group.lastRevision, group.clauseId]), [[5, 6, first], [4, 4, second], [2, 3, first]])

  // A colleague names the revision after another save has already followed it.
  await editor.goto(versions + "?compare=5")
  await editor.getByLabel("Snapshot name for revision 5", { exact: true }).fill("Named checkpoint")
  await button(editor, "Save snapshot").click()
  await editor.getByText("Named checkpoint", { exact: true }).waitFor()
  await history.goto(versions)
  await history.getByText("Named checkpoint", { exact: true }).waitFor()
  await history.getByRole("link", { name: "Edit history", exact: true }).click()
  const region = history.getByRole("region", { name: "Edit history", exact: true })
  await region.getByRole("link", { name: "View changes from revision 5 to 6", exact: true }).waitFor()
  await region.getByRole("link", { name: "View changes from revision 4 to 5", exact: true }).waitFor()

  await owner.reload()
  await saveWording(owner, first, "New editing session. ", 7)
  await editor.goto(contract)
  await saveWording(editor, first, "Second author. ", 8)

  const [lastSave] = (await listContractRevisions(pool, scope)).revisions
  assert.equal(lastSave.authorName, person.name)
  const editorScope = { ...scope, actorId: lastSave.authorId }
  const { rows: [saved] } = await withOrganisationRead(pool, editorScope, client => client.query(
    "SELECT request_id AS \"requestId\", editor_session_id AS \"editorSessionId\" FROM crossclause.contract_revision WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = 8",
    [organisationId, projectId, contractId],
  ))
  assert(saved.editorSessionId)
  const savedDraft = (await readContract(pool, editorScope, 8)).draft
  assert.equal((await saveContract(pool, editorScope, { ...saved, base: 7, draft: savedDraft })).revision, 8)
  assert.equal((await saveContract(pool, editorScope, {
    ...saved, editorSessionId: randomUUID(), base: 7, draft: savedDraft,
  })).status, "conflict")

  const multiple = structuredClone(savedDraft)
  addWording(multiple, first, "Multi-clause change in the first clause.")
  addWording(multiple, second, "Multi-clause change in the second clause.")
  assert.equal((await saveContract(pool, editorScope, {
    requestId: randomUUID(), editorSessionId: saved.editorSessionId, base: 8, draft: multiple,
  })).revision, 9)

  await history.reload()
  const rows = region.getByRole("listitem")
  assert.equal(await rows.count(), 7)
  await rows.filter({ hasText: "Revision 9" }).getByText("Document edit", { exact: true }).waitFor()
  await rows.filter({ hasText: "Revision 8" }).getByText(person.name, { exact: false }).waitFor()
  await rows.filter({ hasText: "Revision 7" }).getByText("Browser Owner (you)", { exact: false }).waitFor()
  const early = rows.filter({ hasText: "Revisions 2–3" })
  assert.equal(await early.locator("time").count(), 2)
  assert(!(await region.textContent()).includes(saved.editorSessionId))
  await early.getByRole("link", { name: "View changes from revision 1 to 3", exact: true }).click()
  const comparison = history.getByRole("region", { name: "Revision 1 compared with 3", exact: true })
  await comparison.getByText(/Second saved wording/).waitFor()
  assert.equal(await comparison.getByText(/New editing session|Second author|Multi-clause change/).count(), 0)
  const fixedGroup = history.url()
  assert.equal((await readContract(pool, scope)).revision, 9)

  await owner.goto(project + "/people")
  await button(owner, "Remove access for " + person.name).click()
  await button(owner, "Remove access for " + person.name).waitFor({ state: "hidden" })
  assert.equal((await editor.request.get(fixedGroup)).status(), 404)
  assert.deepEqual((await listContractEditGroups(pool, editorScope)).groups, [])
  await history.getByRole("link", { name: "Individual revisions", exact: true }).click()
  const individual = history.getByRole("region", { name: "Version history", exact: true })
  await individual.getByText("Revision 1", { exact: true }).waitFor()
  await individual.getByRole("link", { name: "View changes saved in revision 3", exact: true }).waitFor()

  // Force a second page and keep the original two-save group wholly on it.
  for (let base = 9; base < 39; base++) {
    const draft = structuredClone(multiple)
    addWording(draft, first, "Synthetic isolated editing session " + base)
    assert.equal((await saveContract(pool, scope, {
      requestId: randomUUID(), editorSessionId: randomUUID(), base, draft,
    })).revision, base + 1)
  }
  const newest = await listContractEditGroups(pool, scope)
  assert.equal(newest.groups.length, 30)
  assert.equal(newest.olderThan, 10)
  const older = await listContractEditGroups(pool, scope, newest.olderThan)
  assert.deepEqual(older.groups.map(group => [group.firstRevision, group.lastRevision]),
    [[9, 9], [8, 8], [7, 7], [6, 6], [5, 5], [4, 4], [2, 3]])
  assert.equal(older.olderThan, undefined)

  const [checkpoint] = await listContractSnapshots(pool, scope)
  assert.equal(checkpoint.revision, 5)
  const { rows: sessions } = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT DISTINCT editor_session_id AS id FROM crossclause.contract_revision WHERE contract_id = $1 AND editor_session_id IS NOT NULL",
    [contractId],
  ))
  const copy = await history.request.get(versions + "/" + checkpoint.id + "/print/content")
  assert.equal(copy.status(), 200)
  const html = await copy.text()
  assert(sessions.length > 0 && sessions.every(session => !html.includes(session.id)))
  const restore = { base: 39, requestId: randomUUID() }
  assert.equal((await restoreContractSnapshot(pool, scope, checkpoint.id, restore)).revision, 40)
  assert.equal((await restoreContractSnapshot(pool, scope, checkpoint.id, restore)).revision, 40)
  const reversal = { revision: 40, base: 40, requestId: randomUUID() }
  assert.equal((await applyHistoricalUndo(pool, scope, reversal)).revision, 41)
  assert.equal((await applyHistoricalUndo(pool, scope, reversal)).revision, 41)

  const [reversed, restored] = (await listContractEditGroups(pool, scope)).groups
  assert.deepEqual([reversed.firstRevision, reversed.lastRevision, reversed.restoredFrom, reversed.undoesRevision], [41, 41, null, 40])
  assert.deepEqual([restored.firstRevision, restored.lastRevision, restored.restoredFrom, restored.undoesRevision], [40, 40, 5, null])
  assert(reversed.authorId === scope.actorId && restored.authorId === scope.actorId)
  assert.deepEqual((await listContractEditGroups(pool, editorScope)).groups, [])

  const next = structuredClone((await readContract(pool, scope)).draft)
  addWording(next, first, "A later save outside the comparison.")
  assert.equal((await saveContract(pool, scope, {
    requestId: randomUUID(), editorSessionId: randomUUID(), base: 41, draft: next,
  })).revision, 42)
  await history.goto(versions + "?history=edits")
  for (const [label, selected, before, last] of [
    ["Restored from revision 5", 5, 39, 40],
    ["Reversed revision 40", 40, 40, 41],
  ]) {
    const source = region.getByRole("link", { name: label, exact: true })
    await source.waitFor()
    assert.equal(await source.count(), 1)
    assert.equal(await source.getAttribute("href"), new URL(contract).pathname + "?revision=" + selected)
    const entry = rows.filter({ has: history.getByRole("link", { name: label, exact: true }) })
    await entry.getByText("Browser Owner (you)", { exact: false }).waitFor()
    assert.equal(await entry.locator("time").count(), 1)
    await entry.getByRole("link", { name: "View changes from revision " + before + " to " + last, exact: true }).click()
    const compared = history.getByRole("region", { name: "Revision " + before + " compared with " + last, exact: true })
    await compared.getByText(/Synthetic isolated editing session 38/).waitFor()
    assert.equal(await compared.getByText(/A later save outside the comparison/).count(), 0)
    assert.equal((await editor.request.get(history.url())).status(), 404)
  }
} finally {
  await Promise.all([browser.close(), pool.end()])
}
