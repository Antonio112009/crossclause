// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { nameContractSnapshot, restoreContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractGoverningLaw, createContract, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const lawLabel = (page, name) => page.getByText("Governing law · " + name, { exact: false })
const submit = page => page.getByRole("button", { name: "Save governing law", exact: true }).click()
const laws = { scotland: { code: "SC", customName: null }, custom: { code: "other", customName: "New York" } }

try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Governing law proof")
  await owner.getByRole("button", { name: "Create project", exact: true }).click()
  await owner.getByRole("heading", { name: "Governing law proof", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic jurisdiction agreement", undefined, laws.scotland))
  const { draft } = await readContract(pool, scope)
  const wording = "Written notice begins the review window."
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const original = await readContract(pool, scope)
  const named = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Scottish draft" })
  assert(named)
  const editor = project + "/contracts/" + scope.contractId
  const settings = editor + "/settings"
  const live = await ownerContext.newPage()
  await live.goto(editor)
  await lawLabel(live, "Scotland").waitFor()
  await owner.goto(editor)
  await owner.getByRole("link", { name: "Change governing law", exact: true }).click()
  await owner.waitForURL(settings)
  assert.equal(await owner.getByRole("combobox", { name: "Governing law", exact: true }).inputValue(), "SC")
  await submit(owner)
  await owner.waitForURL(editor)
  assert.equal((await readContract(pool, scope)).revision, 2)

  const stale = await ownerContext.newPage()
  await stale.goto(settings)
  await stale.getByRole("combobox", { name: "Governing law", exact: true }).selectOption("NI")
  await owner.getByRole("link", { name: "Change governing law", exact: true }).click()
  await owner.getByRole("combobox", { name: "Governing law", exact: true }).selectOption("other")
  await owner.getByLabel("Name of legal system", { exact: true }).fill(laws.custom.customName)
  await submit(owner)
  await owner.waitForURL(editor)
  await lawLabel(owner, laws.custom.customName).waitFor()
  await lawLabel(live, laws.custom.customName).waitFor()
  await live.getByTestId("canvas").getByText(wording, { exact: true }).waitFor()
  await submit(stale)
  await stale.getByRole("alert").filter({ hasText: "The draft changed. Reopen these settings to review the current revision." }).waitFor()
  const current = await readContract(pool, scope)
  assert.equal(current.revision, 3)
  assert.deepEqual(current.draft, original.draft)
  assert.deepEqual((await listContractRevisions(pool, scope)).revisions[0].authorId, scope.actorId)
  await owner.goto(editor + "?revision=2")
  await lawLabel(owner, "Scotland").waitFor()
  assert.equal(await owner.getByRole("link", { name: "Change governing law", exact: true }).count(), 0)
  await owner.goto(editor + "/checks?snapshot=" + named.id)
  await lawLabel(owner, "Scotland").waitFor()

  const reader = await browser.newPage()
  const colleague = { email: "reader@example.test", name: "Jurisdiction reader", role: "reader", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  const readerId = (await listProjectAccess(pool, scope)).find(person => person.email === colleague.email)?.id
  assert(readerId)
  await reader.goto(editor)
  await lawLabel(reader, laws.custom.customName).waitFor()
  assert.equal(await reader.getByRole("link", { name: "Change governing law", exact: true }).count(), 0)
  assert.equal((await reader.request.get(settings)).status(), 404)

  const clear = { requestId: randomUUID(), base: 3, law: null }
  assert.equal((await changeContractGoverningLaw(pool, { ...scope, actorId: readerId }, clear)).status, "unavailable")
  assert.equal((await changeContractGoverningLaw(pool, scope, clear)).revision, 4)
  assert.equal((await changeContractGoverningLaw(pool, scope, clear)).revision, 4)
  assert.equal((await changeContractGoverningLaw(pool, scope, { ...clear, law: laws.scotland })).status, "conflict")
  await lawLabel(live, "To be selected").waitFor()
  assert.equal((await restoreContractSnapshot(pool, scope, named.id, { requestId: randomUUID(), base: 4 })).revision, 5)
  await lawLabel(live, "Scotland").waitFor()
  assert.deepEqual((await readContract(pool, scope, 3)).governingLaw, laws.custom)
  assert.deepEqual((await readContract(pool, scope, 2)).governingLaw, laws.scotland)

  const archive = { requestId: randomUUID(), base: 5, law: laws.custom }
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await owner.request.get(settings)).status(), 404)
  assert.equal((await changeContractGoverningLaw(pool, scope, archive)).status, "unavailable")
  assert.equal((await readContract(pool, scope)).revision, 5)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
