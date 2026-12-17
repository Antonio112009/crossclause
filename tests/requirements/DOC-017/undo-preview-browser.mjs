// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const author = await browser.newPage()
  const colleague = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [author, colleague, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(author, { origin, email: "owner@example.test", password })
  await author.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await author.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  await author.getByLabel("Project name").fill("Historical edits project")
  await button(author, "Create project").click()
  await author.getByRole("heading", { name: "Historical edits project", exact: true }).waitFor()
  const project = author.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  await author.goto(project + "/people")
  const invitedEditor = { email: "editor@example.test", name: "Second author", role: "editor", password }
  await registerColleague(author, colleague, invitedEditor)
  await enrolFirstSession(colleague, { origin, ...invitedEditor })
  const invitedReader = { email: "reader@example.test", name: "Fixture reader", role: "reader", password }
  await registerColleague(author, reader, invitedReader)
  await enrolFirstSession(reader, { origin, ...invitedReader })

  const scope = { organisationId, projectId, contractId: randomUUID(), actorId }
  const access = await listProjectAccess(pool, scope)
  const editor = { ...scope, actorId: access.find(grant => grant.email === invitedEditor.email)?.id }
  assert(editor.actorId)
  assert(await createContract(pool, scope, "Synthetic deadline agreement"))
  const url = project + "/contracts/" + scope.contractId + "/versions"
  const initial = await readContract(pool, scope)
  const [clause] = initial.draft.order
  const draft = structuredClone(initial.draft)
  const originalDeadline = "Give notice within 14 days."
  const changedDeadline = "Give notice within 30 days."
  const laterDeadline = "Give notice within 45 days."
  const laterSentence = "Copy the new accounts contact."
  draft.clauses[clause].content = [paragraph(originalDeadline), paragraph("Copy accounts.")]
  const save = async (version, scope) => {
    const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: version - 1, draft })
    assert.equal(saved.status, "saved")
    assert.equal(saved.revision, version)
  }
  await save(2, scope)
  draft.clauses[clause].content[0] = paragraph(changedDeadline)
  await save(3, scope)
  draft.clauses[clause].content[1] = paragraph(laterSentence)
  await save(4, editor)

  await author.goto(url)
  await author.getByRole("link", { name: "Preview undo of revision 3", exact: true }).click()
  const preview = revision => author.getByRole("region", { name: "Preview undo of revision " + revision, exact: true })
  await preview(3).getByText(originalDeadline + " " + laterSentence, { exact: true }).waitFor()
  await preview(3).getByText(changedDeadline + " " + laterSentence, { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 4)
  assert.equal((await reader.request.get(url + "?undo=3")).status(), 404)
  assert.equal((await author.request.get(url + "?undo=99")).status(), 404)

  draft.clauses[clause].content[0] = paragraph(laterDeadline)
  await save(5, editor)
  await author.reload()
  await preview(3).getByText("Review the conflicting changes manually.", { exact: true }).waitFor()
  for (const wording of [originalDeadline, changedDeadline, laterDeadline]) {
    const comparisons = preview(3).locator(".snapshot-text p").filter({ hasText: wording })
    assert.equal(await comparisons.count(), 1)
  }

  const schedule = "clause-" + randomUUID()
  draft.order.push(schedule)
  draft.clauses[schedule] = { type: "doc", attrs: { title: "Evidence schedule" }, content: [paragraph("Keep the delivery report.")] }
  await save(6, scope)
  draft.clauses[clause].content[1].content.push({ type: "reference", attrs: { target: schedule } })
  await save(7, editor)
  await author.goto(url + "?undo=6")
  await preview(6).getByText("Review the references that would lose their targets.", { exact: true }).waitFor()
  await preview(6).getByText(/→ Evidence schedule/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 7)
  const earlier = await readContract(pool, scope, 3)
  assert.equal(earlier.draft.clauses[clause].content[0].content[0].text, changedDeadline)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
