// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { approveSnapshot, returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const screenshots = process.env.CROSSCLAUSE_OVERVIEW_SCREENSHOTS
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const browser = await chromium.launch()
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true })
const counts = page => page.getByRole("list", { name: "Work in this organisation", exact: true })
const count = (page, label, value) => counts(page).getByRole("link", { name: `${label} ${value}`, exact: true })
const labels = async page => (await counts(page).getByRole("listitem").allInnerTexts()).map(text => text.split("\n")[0].trim())
const attention = page => page.getByRole("region", { name: "Needs attention", exact: true })
const reasons = (page, title) => attention(page).getByRole("list", { name: title, exact: true })
const row = (page, title) => page.locator(".project-contract-entry").filter({
  has: page.getByRole("link", { name: title, exact: true }),
})
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  await count(owner, "Awaiting my review", 0).waitFor()
  await attention(owner).getByText("Nothing needs your attention.", { exact: true }).waitFor()

  const project = { organisationId, actorId, projectId: randomUUID() }
  const other = { ...project, projectId: randomUUID() }
  const projectName = "Overview fixture project"
  const otherName = "Separate confidential project"
  assert(await createProject(pool, project, project.projectId, projectName))
  assert(await createProject(pool, other, other.projectId, otherName))
  async function draft(scope, title, starter) {
    const contract = { ...scope, contractId: randomUUID() }
    assert(await createContract(pool, contract, title, starter))
    return contract
  }
  async function submit(contract, revision = 1) {
    const snapshot = await nameContractSnapshot(pool, contract, { id: randomUUID(), name: "Terms for review", revision })
    assert(await submitSnapshotForReview(pool, contract, snapshot.id))
    return snapshot
  }
  const pending = await draft(project, "Pending services agreement")
  const flagged = await draft(project, "Flagged confidentiality agreement", { id: "nda", version: 1 })
  const approved = await draft(project, "Approved support terms")
  const hidden = await draft(other, "Confidential supplier terms")
  const pendingSnapshot = await submit(pending)
  const wording = (await readContract(pool, approved)).draft
  wording.clauses[wording.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Synthetic agreed terms." }] }]
  assert.equal((await saveContract(pool, approved, { base: 1, requestId: randomUUID(), draft: wording })).status, "saved")
  assert.equal(await approveSnapshot(pool, approved, (await submit(approved, 2)).id, "The wording is acceptable."), "saved")
  await submit(hidden)
  const { draft: { order } } = await readContract(pool, flagged)
  const noteId = randomUUID()
  assert(await createClauseNote(pool, flagged, {
    id: noteId, revision: 1, clause: order[0], reason: "client", body: "Check this term with the client.",
  }))

  await owner.reload()
  await count(owner, "Awaiting my review", 2).waitFor()
  await count(owner, "Clause flags", 1).waitFor()
  await counts(owner).getByText("Contracts 4", { exact: true }).waitFor()
  const titles = await attention(owner).locator(".attention-list > li > p > strong").allTextContents()
  assert.deepEqual(titles, ["Pending services agreement", "Confidential supplier terms", "Flagged confidentiality agreement", "Approved support terms"])
  assert.deepEqual(await attention(owner).locator(".attention-list > li > p > span").allTextContents(),
    [projectName, otherName, projectName, projectName])
  const review = reasons(owner, "Pending services agreement").getByRole("link", { name: "Review revision 1 · Submitted by you", exact: true })
  const contractUrl = contract => `${organisation}/projects/${contract.projectId}/contracts/${contract.contractId}`
  assert.equal(new URL(await review.getAttribute("href"), origin).href, `${contractUrl(pending)}/versions#snapshot-${pendingSnapshot.id}`)
  const projectLink = owner.getByRole("link", { name: projectName, exact: true })
  await projectLink.getByText("3 contracts", { exact: true }).waitFor()
  await projectLink.getByText(/^Last saved /).waitFor()
  await projectLink.getByText("3 need attention", { exact: true }).waitFor()
  for (const [label, value, path] of [["Awaiting my review", 2, "/reviews"], ["Clause flags", 1, "/questions#open-clause-flags"]]) {
    assert.equal(new URL(await count(owner, label, value).getAttribute("href"), origin).href, organisation + path)
  }
  const questions = counts(owner).getByRole("link", { name: /^Open questions [1-9]/ })
  assert.equal(new URL(await questions.getAttribute("href"), origin).href, organisation + "/questions")
  await capture(owner, "organisation")
  await review.click()
  await owner.waitForURL(`${contractUrl(pending)}/versions#snapshot-${pendingSnapshot.id}`)
  await owner.goto(organisation)
  await reasons(owner, "Approved support terms").getByRole("link", { name: /open questions?$/ }).click()
  await owner.waitForURL(contractUrl(approved))
  await owner.goto(organisation)
  await reasons(owner, "Flagged confidentiality agreement").getByRole("link", { name: "1 clause flag", exact: true }).click()
  await owner.waitForURL(`${contractUrl(flagged)}/notes#note-${noteId}`)

  const projectUrl = `${organisation}/projects/${project.projectId}`
  await owner.goto(projectUrl)
  await row(owner, "Pending services agreement").getByText("In review", { exact: true }).waitFor()
  await row(owner, "Approved support terms").getByText("Approved", { exact: true }).waitFor()
  const flaggedRow = row(owner, "Flagged confidentiality agreement")
  await flaggedRow.getByText("Draft", { exact: true }).waitFor()
  const surfaces = await Promise.all(["Pending services agreement", "Approved support terms", "Flagged confidentiality agreement"]
    .map(title => row(owner, title).locator(".contract-review-status").evaluate(status => getComputedStyle(status).backgroundColor)))
  assert.equal(new Set(surfaces).size, 3)
  assert.notEqual(await flaggedRow.locator(".project-contract-type").textContent(), "Unclassified")
  const { rows: [head] } = await admin.query(
    "SELECT author_name, created_at FROM crossclause.contract_revision WHERE contract_id = $1", [flagged.contractId])
  await flaggedRow.getByText(head.author_name, { exact: true }).waitFor()
  assert.equal(await flaggedRow.locator("time").getAttribute("datetime"), head.created_at.toISOString())
  const columns = await owner.locator(".project-contract-status").evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().left))
  assert.equal(new Set(columns.map(Math.round)).size, 1)
  const lastRow = await owner.locator(".project-contract-entry").last().boundingBox()
  const form = await owner.getByLabel("Contract title", { exact: true }).boundingBox()
  assert(lastRow && form && lastRow.y < form.y)
  await capture(owner, "project")
  await owner.getByRole("button", { name: "Cards", exact: true }).click()
  await flaggedRow.getByText("Draft", { exact: true }).waitFor()
  await capture(owner, "project-cards")
  await owner.getByRole("button", { name: "List", exact: true }).click()
  await owner.setViewportSize({ width: 390, height: 800 })
  assert(await fits(owner))
  await capture(owner, "project-narrow")
  await owner.goto(organisation)
  await count(owner, "Awaiting my review", 2).waitFor()
  assert(await fits(owner))
  await capture(owner, "organisation-narrow")
  await owner.setViewportSize({ width: 1440, height: 900 })

  await admin.query("REVOKE SELECT ON crossclause.snapshot_review_request FROM crossclause_app")
  try {
    await owner.reload()
    await counts(owner).getByRole("status").getByText("Unavailable", { exact: true }).waitFor()
    assert.equal(await counts(owner).getByRole("link", { name: /Awaiting my review/ }).count(), 0)
    await attention(owner).getByRole("status").waitFor()
    assert.equal(await attention(owner).getByText("Nothing needs your attention.", { exact: true }).count(), 0)
    await count(owner, "Clause flags", 1).waitFor()
  } finally {
    await admin.query("GRANT SELECT ON crossclause.snapshot_review_request TO crossclause_app")
  }

  for (const [role, expected] of [
    ["editor", ["Clause flags", "Broken links", "Open questions", "Contracts"]],
    ["reviewer", ["Awaiting my review", "Clause flags", "Contracts"]],
    ["reader", ["Contracts"]],
  ]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    const email = `overview-${role}@example.test`
    await owner.goto(projectUrl + "/people")
    await registerColleague(owner, page, { name: "Overview " + role, email, role, password })
    await enrolFirstSession(page, { origin, email, password })
    await page.goto(organisation)
    await page.getByRole("link", { name: projectName, exact: true }).waitFor()
    assert.deepEqual((await labels(page)).map(label => label.replace(/ \d+$/, "")), expected)
    await counts(page).getByText("Contracts 3", { exact: true }).waitFor()
    const html = await (await page.request.get(organisation)).text()
    assert(!html.includes(otherName) && !html.includes("Confidential supplier terms"))
    assert.equal(await attention(page).count(), role === "reader" ? 0 : 1)
    if (role === "reviewer") {
      await count(page, "Awaiting my review", 1).waitFor()
      await reasons(page, "Pending services agreement").getByRole("link", { name: "Review revision 1", exact: true }).click()
      await page.waitForURL(`${contractUrl(pending)}/versions#snapshot-${pendingSnapshot.id}`)
    }
    if (role === "reader") {
      await page.goto(projectUrl)
      await row(page, "Pending services agreement").waitFor()
      assert.equal(await page.locator(".contract-review-status").count(), 0)
    }
    await context.close()
  }

  // Only six contracts are named. The rest are counted.
  assert.equal(await returnSnapshotForRevision(pool, pending, pendingSnapshot.id, "Please clarify the scope."), "saved")
  for (let index = 1; index <= 4; index++) await submit(await draft(project, `Further agreement ${index}`))
  await owner.goto(projectUrl)
  await row(owner, "Pending services agreement").getByText("Returned", { exact: true }).waitFor()
  await owner.goto(organisation)
  await attention(owner).getByText("2 more contracts need attention.", { exact: true }).waitFor()
  assert.equal(await attention(owner).locator(".attention-list > li").count(), 6)
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
