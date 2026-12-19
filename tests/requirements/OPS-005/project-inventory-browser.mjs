// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { PNG } from "pngjs"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract, createContractFromProjectTemplate, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enqueueIntegrityRun, integrityCheck } from "../../../src/server/integrity-runs.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { saveProjectHold } from "../../../src/server/project-holds.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { createProject, readProjectDeletionReview } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const projectId = randomUUID()
  const otherProjectId = randomUUID()
  const projectScope = { organisationId, projectId, actorId }
  const project = `${organisation}/projects/${projectId}`
  const settings = `${project}/settings`
  const deletionReview = settings + "/deletion-review"
  assert(await createProject(pool, projectScope, projectId, "Fictional retention project"))
  assert(await createProject(pool, projectScope, otherProjectId, "Separate inventory project"))
  assert(await createContract(pool, { ...projectScope, projectId: otherProjectId, contractId: randomUUID() }, "Other contract"))
  const summary = owner.getByRole("region", { name: "Data held in this project", exact: true })
  const expectCounts = async counts => {
    await summary.waitFor()
    assert.deepEqual(await summary.locator("dt").allTextContents(), [
      "Contracts", "Saved revisions", "Named snapshots", "Internal notes", "Stored integrity runs",
    ])
    assert.deepEqual(await summary.locator("dd").allTextContents(), counts)
  }
  const projectData = owner.getByRole("region", { name: "Project data", exact: true })
  const sharedData = owner.getByRole("region", { name: "Shared organisation records", exact: true })
  async function expectReviewCounts(projectCounts, sharedCounts) {
    await owner.getByRole("heading", { name: "Review project deletion", exact: true }).waitFor()
    assert.deepEqual(await projectData.locator("dd").allTextContents(), projectCounts)
    assert.deepEqual(await sharedData.locator("dd").allTextContents(), sharedCounts)
  }

  await owner.goto(settings)
  await expectCounts(["0", "0", "0", "0", "0"])
  await owner.getByRole("link", { name: "Review project deletion", exact: true }).click()
  await expectReviewCounts(Array(8).fill("0"), Array(3).fill("0"))
  const notAProject = await owner.request.get(`${organisation}/projects/${randomUUID()}/settings/deletion-review`)
  assert.equal(notAProject.status(), 404)

  const template = await createProjectTemplate(pool, projectScope, randomUUID(), {
    name: "Inventory fixture template", purpose: "", headings: ["Services", "Payment"],
  })
  assert(template)
  const contractId = randomUUID()
  const scope = { ...projectScope, contractId }
  assert(await createContractFromProjectTemplate(pool, scope, "Synthetic inventory agreement", {
    id: template.id, version: template.version,
  }, null))
  const { draft } = await readContract(pool, scope)
  const clause = draft.order[0]
  draft.clauses[clause].content[0].content = [{ type: "text", text: "Fictional retained terms." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  const png = new PNG({ width: 16, height: 8 })
  png.data.fill(255)
  const logo = new File([PNG.sync.write(png)], "inventory-logo.png", { type: "image/png" })
  const letterheadId = randomUUID()
  assert.equal(await saveLetterhead(pool, scope, {
    id: letterheadId, base: 0, requestId: randomUUID(), details: { ...plainLetterhead, name: "Inventory letterhead" }, logo,
  }), "saved")
  assert.equal((await changeContractLetterhead(pool, scope, {
    base: 2, requestId: randomUUID(), selection: { id: letterheadId, version: 1 },
  })).revision, 3)
  draft.clauses[clause].content[0].content = [{ type: "text", text: "Updated fictional terms." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft })).revision, 4)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Inventory fixture" })
  assert(snapshot)
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 4, clause, reason: "note", body: "Fictional note." }))
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, randomUUID(), integrityCheck.clauses))
  const client = await createOrganisationClient(pool, scope, randomUUID(), "Shared fixture client")
  assert(client)
  assert(await linkProjectClient(pool, projectScope, client.id))
  assert(await linkProjectClient(pool, { ...projectScope, projectId: otherProjectId }, client.id))
  const word = await owner.request.get(`${project}/contracts/${contractId}/versions/${snapshot.id}/print/word`)
  assert.equal(word.status(), 200)
  assert.match(word.headers()["content-disposition"], /attachment/)
  await owner.goto(`${project}/people`)
  const invitee = { email: "editor@example.test", name: "Inventory Editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  assert.equal((await editor.request.get(`${project}/contracts/${contractId}`)).status(), 200)
  assert.equal((await editor.request.get(settings)).status(), 404)
  assert.equal((await editor.request.get(deletionReview)).status(), 404)

  await owner.goto(settings)
  const savedCounts = ["1", "4", "1", "1", "1"]
  const projectCounts = [...savedCounts, String(draft.order.length), "1", "1"]
  const sharedCounts = ["1", "1", "1"]
  await expectCounts(savedCounts)
  await owner.getByRole("link", { name: "Review project deletion", exact: true }).click()
  await expectReviewCounts(projectCounts, sharedCounts)
  await owner.getByText("Active project", { exact: true }).waitFor()
  await owner.getByText("No active preservation hold", { exact: true }).waitFor()
  assert.deepEqual(await projectData.locator("dt").allTextContents(), [
    "Contracts", "Saved revisions", "Named snapshots", "Internal notes", "Stored integrity runs",
    "Indexed current clauses", "Export audit events", "Project template versions in use",
  ])
  assert.deepEqual(await sharedData.locator("dt").allTextContents(), ["Linked client records", "Pinned letterhead versions", "Pinned logo assets"])
  const pending = owner.getByRole("region", { name: "Separate checks", exact: true })
  await pending.getByText(/when the last affected backup expires/).waitFor()
  assert.equal(await pending.locator("dd").count(), 0)
  assert.equal(await owner.getByRole("button", { name: /delete/i }).count(), 0)
  assert.equal(await owner.getByText("Shared fixture client", { exact: true }).count(), 0)

  assert.equal(await saveProjectHold(pool, projectScope, {
    base: 0, active: true, reason: "Keep the synthetic inventory", requestId: randomUUID(),
  }), "saved")
  await owner.reload()
  await owner.getByRole("status").filter({ hasText: "A preservation hold blocks deletion." }).waitFor()
  await expectReviewCounts(projectCounts, sharedCounts)
  await owner.getByRole("link", { name: "Back to project settings", exact: true }).click()
  await owner.getByRole("button", { name: "Archive project", exact: true }).click()
  await owner.getByText("Archived · Read only", { exact: true }).waitFor()
  await expectCounts(savedCounts)
  await owner.goto(deletionReview)
  await owner.getByText("Archived project", { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: "A preservation hold blocks deletion." }).waitFor()
  await expectReviewCounts(projectCounts, sharedCounts)

  assert.equal(await saveProjectHold(pool, projectScope, {
    base: 1, active: false, reason: "Synthetic review complete", requestId: randomUUID(),
  }), "saved")
  await owner.reload()
  await owner.getByText("No active preservation hold", { exact: true }).waitFor()
  await owner.getByRole("link", { name: "Back to project settings", exact: true }).click()
  await owner.getByRole("button", { name: "Restore project", exact: true }).click()
  await owner.getByText("Active", { exact: true }).waitFor()
  await expectCounts(savedCounts)
  await owner.goto(deletionReview)
  await expectReviewCounts(projectCounts, sharedCounts)
  assert.equal((await readProjectDeletionReview(pool, projectScope)).archivedAt, null)

  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language", exact: true }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(deletionReview)
  await owner.getByRole("heading", { name: "Проверка перед удалением проекта", exact: true }).waitFor()
  assert.deepEqual(await owner.getByRole("region", { name: "Данные проекта", exact: true }).locator("dd").allTextContents(), projectCounts)

  const longProjectId = randomUUID()
  const longProjectName = "W".repeat(160)
  assert(await createProject(pool, projectScope, longProjectId, longProjectName))
  await owner.setViewportSize({ width: 390, height: 900 })
  await owner.goto(`${organisation}/projects/${longProjectId}/settings/deletion-review`)
  await owner.getByText(longProjectName, { exact: true }).waitFor()
  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.equal(overflow, 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
