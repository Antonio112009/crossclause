// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { setContractFavourite } from "../../../src/server/contract-favourites.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, listContractsWithReviewStatus, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { approveSnapshot, returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const review = page => page.getByLabel("Review status", { exact: true })
const card = (page, contract) => page.locator(".project-contract-entry").filter({
  has: page.getByRole("link", { name: contract.title, exact: true }),
})

async function createDraft(project, title, named) {
  const scope = { ...project, contractId: randomUUID() }
  assert(await createContract(pool, scope, title))
  if (!named) return { scope, title }
  const { draft } = await readContract(pool, scope)
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Synthetic agreed terms." }] }]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), name: "Submitted terms", revision: 2 })
  assert(snapshot)
  assert(await submitSnapshotForReview(pool, scope, snapshot.id))
  return { scope, title, snapshot }
}

try {
  const owner = await browser.newPage({ viewport: { width: 1100, height: 800 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const project = { organisationId, actorId, projectId: randomUUID() }
  assert(await createProject(pool, project, project.projectId, "Synthetic filter project"))
  const projectUrl = `${organisation}/projects/${project.projectId}`
  const pending = await createDraft(project, "Pending terms", true)
  const approved = await createDraft(project, "Approved terms", true)
  const returned = await createDraft(project, "Returned terms", true)
  const draft = await createDraft(project, "Unsubmitted terms", false)
  assert.equal(await approveSnapshot(pool, approved.scope, approved.snapshot.id, "The wording is acceptable."), "saved")
  assert.equal(await returnSnapshotForRevision(pool, returned.scope, returned.snapshot.id, "Clarify the scope."), "saved")
  for (const contract of [pending, approved, returned]) {
    assert.equal(await setContractTag(pool, contract.scope, "Review batch", true), true)
  }
  for (const contract of [approved, pending, draft]) {
    assert.equal(await setContractFavourite(pool, contract.scope, true), "saved")
  }

  await owner.goto(projectUrl)
  for (const [contract, status] of [[pending, "In review"], [approved, "Approved"], [returned, "Returned"], [draft, "Draft"]]) {
    await card(owner, contract).getByText(status, { exact: true }).waitFor()
    const description = await card(owner, contract).getByRole("link", { name: contract.title, exact: true })
      .getAttribute("aria-describedby")
    assert(description?.split(" ").includes(`contract-review-status-${contract.scope.contractId}`))
  }
  await review(owner).selectOption("inReview")
  await owner.getByLabel("Tag", { exact: true }).selectOption({ label: "Review batch" })
  await owner.getByRole("button", { name: "Apply filters", exact: true }).click()
  await owner.waitForURL(url => url.searchParams.get("review") === "inReview" && url.searchParams.has("tag"))
  await card(owner, pending).waitFor()
  assert.equal(await owner.locator(".project-contract-entry").count(), 1)
  await owner.getByRole("link", { name: "Favourites", exact: true }).click()
  await owner.waitForURL(url => url.searchParams.get("view") === "favourites")
  assert.equal(new URL(owner.url()).searchParams.get("review"), "inReview")
  assert.equal(await owner.locator(".project-contract-entry").count(), 1)
  await review(owner).selectOption("returned")
  await owner.getByRole("button", { name: "Apply filters", exact: true }).click()
  await owner.getByText("No contracts match the selected filters.", { exact: true }).waitFor()
  await owner.getByRole("link", { name: "All contracts", exact: true }).click()
  await card(owner, returned).waitFor()

  const { draft: newWording } = await readContract(pool, approved.scope)
  newWording.clauses[newWording.order[0]].content[0].content[0].text = "Later working terms."
  assert.equal((await saveContract(pool, approved.scope, { base: 2, requestId: randomUUID(), draft: newWording })).status, "saved")
  await owner.goto(projectUrl + "?review=approved")
  await owner.getByText("No contracts match the selected filters.", { exact: true }).waitFor()
  await owner.goto(projectUrl + "?review=draft")
  await card(owner, approved).getByText("Draft", { exact: true }).waitFor()
  await card(owner, draft).waitFor()
  assert.equal(await owner.locator(".project-contract-entry").count(), 2)
  await owner.goto(`${projectUrl}/contracts/${approved.scope.contractId}/versions`)
  await owner.getByText("Approved internally", { exact: true }).waitFor()

  await owner.goto(projectUrl + "/people")
  const invite = { email: "review-list-reader@example.test", name: "Synthetic review list reader", role: "reader", password }
  await registerColleague(owner, reader, invite)
  await enrolFirstSession(reader, { origin, ...invite })
  await reader.goto(projectUrl + "?review=returned")
  await card(reader, returned).waitFor()
  assert.equal(await reader.locator(".project-contract-entry").count(), 4)
  assert.equal(await review(reader).count(), 0)
  assert.equal(await reader.locator(".contract-review-status").count(), 0)
  const readerId = (await listProjectAccess(pool, project)).find(person => person.email === invite.email)?.id
  assert(readerId)
  assert((await listContractsWithReviewStatus(pool, { ...project, actorId: readerId })).every(row => row.reviewStatus === null))

  const privateProject = { ...project, projectId: randomUUID() }
  assert(await createProject(pool, privateProject, privateProject.projectId, "Another project"))
  await createDraft(privateProject, "Unshared draft", false)
  await owner.goto(projectUrl + "?review=draft&review=returned")
  await card(owner, pending).waitFor()
  assert.equal(await owner.locator(".project-contract-entry").count(), 4)
  assert.equal((await reader.request.get(`${organisation}/projects/${privateProject.projectId}?review=draft`)).status(), 404)
  assert.equal(await setProjectArchived(pool, project, 1, true), "saved")
  await owner.goto(projectUrl + "?review=returned")
  await card(owner, returned).getByText("Returned", { exact: true }).waitFor()
  assert.equal(await owner.locator(".project-contract-entry").count(), 1)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
