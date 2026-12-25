// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
const adminFixture = new URL(fixture.href)
adminFixture.username = "postgres"
adminFixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminFixture.href })
const browser = await chromium.launch()
const workload = (card, count) => card.getByRole("link", {
  name: `${count} ${count === 1 ? "contract" : "contracts"} awaiting my review`, exact: true,
})

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  const second = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  const isolated = { ...scope, organisationId: randomUUID(), projectId: randomUUID(), contractId: randomUUID() }
  assert(await createOrganisation(pool, isolated, "Synthetic isolated owner workspace"))
  assert.equal(await changeOrganisationIsolation(pool, scope, 1, false), "saved")
  const home = origin + "/workspace"
  const queue = workspace + "/reviews"
  const primaryCard = page.locator(".home-organisations > li").filter({ hasText: "Browser Fixture Studio" })
  const isolatedCard = page.locator(".home-organisations > li").filter({ hasText: "Synthetic isolated owner workspace" })
  const reviewLink = (name, revision) => page.getByRole("link", { name: `Revision ${revision} · ${name}`, exact: true })

  await page.goto(home)
  await primaryCard.getByText("Nothing is waiting for you.", { exact: true }).waitFor()
  assert.equal(await primaryCard.getByRole("link", { name: /awaiting my review/ }).count(), 0)
  await page.goto(queue)
  await page.getByText("No contracts are awaiting your review.", { exact: true }).waitFor()

  for (const [index, owner] of [scope, second, isolated].entries()) {
    assert(await createProject(pool, owner, owner.projectId, "Synthetic review project " + (index + 1)))
    assert(await createContract(pool, owner, "Synthetic review agreement " + (index + 1)))
  }
  async function submit(owner, revision, name) {
    const snapshot = await nameContractSnapshot(pool, owner, { id: randomUUID(), revision, name })
    assert(snapshot)
    assert.deepEqual(await submitSnapshotForReview(pool, owner, snapshot.id), { snapshotId: snapshot.id })
    return snapshot
  }
  const initial = await submit(scope, 1, "First version for review")
  const current = await readContract(pool, scope)
  current.draft.clauses[current.draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Revised fictional delivery terms." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: current.draft })).revision, 2)
  const updated = await submit(scope, 2, "Second version for review")
  await submit(second, 1, "Separate agreement for review")
  await submit(isolated, 1, "Isolated agreement for review")

  await page.goto(home)
  await isolatedCard.getByText("Isolated", { exact: true }).waitFor()
  await workload(isolatedCard, 1).waitFor()
  await isolatedCard.getByRole("link", { name: /Synthetic review agreement 3/ }).waitFor()
  assert.equal(await primaryCard.getByRole("link", { name: /Synthetic review agreement 3/ }).count(), 0)
  await workload(primaryCard, 2).click()
  await page.waitForURL(queue)
  assert.equal(await page.getByRole("heading", { name: "Synthetic review agreement 1", exact: true }).count(), 1)
  const versions = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "/versions"
  for (const [name, revision, snapshot] of [["First version for review", 1, initial], ["Second version for review", 2, updated]]) {
    const link = reviewLink(name, revision)
    assert.equal(new URL(await link.getAttribute("href"), origin).href, versions + "#snapshot-" + snapshot.id)
    await link.locator("..").getByText(/Submitted by you/).waitFor()
  }
  await reviewLink("Second version for review", 2).click()
  await page.waitForURL(versions + "#snapshot-" + updated.id)
  await page.goto(origin + "/workspace/" + isolated.organisationId + "/reviews")
  await reviewLink("Isolated agreement for review", 1).waitFor()
  assert.equal(await reviewLink("First version for review", 1).count(), 0)

  const settings = await readProjectSettings(pool, second)
  assert.equal(await setProjectArchived(pool, second, settings.version, true), "saved")
  assert.equal(await returnSnapshotForRevision(pool, scope, updated.id, "The second revision needs another internal pass."), "saved")
  await page.goto(home)
  await workload(primaryCard, 1).click()
  await reviewLink("First version for review", 1).waitFor()
  assert.equal(await reviewLink("Second version for review", 2).count(), 0)
  assert.equal(await reviewLink("Separate agreement for review", 1).count(), 0)

  await admin.query("REVOKE SELECT ON crossclause.snapshot_review_request FROM crossclause_app")
  try {
    await page.goto(home)
    await primaryCard.getByRole("status").getByText("The review queue is unavailable.", { exact: true }).waitFor()
    assert.equal(await primaryCard.getByText("Nothing is waiting for you.", { exact: true }).count(), 0)
    assert.equal(await primaryCard.getByRole("link", { name: /awaiting my review/ }).count(), 0)
    await page.goto(queue)
    await page.getByRole("status").getByText("The review queue is unavailable.", { exact: true }).waitFor()
    assert.equal(await page.getByText("No contracts are awaiting your review.", { exact: true }).count(), 0)
  } finally {
    await admin.query("GRANT SELECT ON crossclause.snapshot_review_request TO crossclause_app")
  }
  await page.goto(home)
  await workload(primaryCard, 1).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
