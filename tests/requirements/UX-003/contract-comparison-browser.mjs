// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { contractComparisonHref } from "../../../src/lib/contract-tabs.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

async function saveWording(scope, wording) {
  const { draft, revision } = await readContract(pool, scope)
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  const result = await saveContract(pool, scope, { requestId: randomUUID(), base: revision, draft })
  assert.equal(result.status, "saved")
  return result.revision
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  const button = (page, name) => page.getByRole("button", { name, exact: true })
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  const company = owner.getByRole("link", { name: /Browser Fixture Studio/ })
  const workspace = await company.getAttribute("href")
  const organisationId = workspace.split("/")[2]
  const roots = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId }

  async function createSource(projectName, title, law, wording) {
    const scope = { ...roots, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, projectName))
    assert(await createContract(pool, scope, title, undefined, { code: law }))
    const revision = await saveWording(scope, wording)
    const project = workspace + "/projects/" + scope.projectId
    return { scope, project, title, revision, path: project + "/contracts/" + scope.contractId }
  }

  const leftText = "The synthetic supplier delivers on Tuesday."
  const rightText = "The synthetic client accepts in five days."
  const left = await createSource("Services project", "Synthetic service agreement", "EW", leftText)
  const right = await createSource("Schedule project", "Synthetic statement of work", "SC", rightText)
  await owner.goto(origin + right.path)
  await owner.getByRole("heading", { name: right.title, exact: true, level: 1 }).waitFor()
  await owner.goto(origin + left.path)
  await owner.getByTestId("canvas").getByText(leftText, { exact: true }).waitFor()
  const open = owner.getByRole("link", { name: `Compare with ${right.title} in a new tab`, exact: true })
  await open.waitFor()

  const popup = owner.waitForEvent("popup")
  await open.click()
  const comparison = await popup
  comparison.setDefaultTimeout(7500)
  await comparison.getByRole("heading", { name: "Compare contracts", exact: true }).waitFor()
  const pinned = new URL(comparison.url())
  assert.equal(pinned.searchParams.get("left"), left.path + `?revision=${left.revision}`)
  assert.equal(pinned.searchParams.get("right"), right.path + `?revision=${right.revision}`)
  const first = comparison.getByRole("region", { name: left.title, exact: true })
  const second = comparison.getByRole("region", { name: right.title, exact: true })
  await first.getByText(leftText, { exact: true }).waitFor()
  await second.getByText(rightText, { exact: true }).waitFor()
  await first.getByText("Governing law · England and Wales", { exact: true }).waitFor()
  await second.getByText("Governing law · Scotland", { exact: true }).waitFor()
  assert.equal(await comparison.locator('[contenteditable="true"]').count(), 0)
  assert.equal(owner.url(), origin + left.path)
  const leftBox = await first.boundingBox()
  const rightBox = await second.boundingBox()
  assert(rightBox.x >= leftBox.x + leftBox.width)
  await comparison.setViewportSize({ width: 520, height: 850 })
  const narrowLeft = await first.boundingBox()
  const narrowRight = await second.boundingBox()
  assert(narrowRight.y >= narrowLeft.y + narrowLeft.height)
  assert.equal(await comparison.locator("body").evaluate(body => body.scrollWidth), 520)

  const update = "The later synthetic draft mentions a new deadline."
  assert.equal(await saveWording(right.scope, update), right.revision + 1)
  await comparison.reload()
  await second.getByText(rightText, { exact: true }).waitFor()
  assert.equal(await second.getByText(update, { exact: true }).count(), 0)
  await second.getByRole("link", { name: "Open source revision", exact: true }).click()
  await comparison.waitForURL(origin + right.path + `?revision=${right.revision}`)
  await comparison.getByTestId("canvas").getByText(rightText, { exact: true }).waitFor()

  const colleague = { email: "reader@example.test", name: "Synthetic comparison reader", role: "reader", password }
  await owner.goto(origin + left.project + "/people")
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  const hidden = await reader.request.get(pinned.href)
  assert.equal(hidden.status(), 404)
  const hiddenMarkup = await hidden.text()
  assert(!hiddenMarkup.includes(leftText) && !hiddenMarkup.includes(rightText))

  await owner.goto(origin + right.project + "/people")
  const secondInvite = await createInvitationLink(owner, colleague)
  await reader.goto(secondInvite)
  await button(reader, "Accept invitation").click()
  await reader.waitForURL(origin + right.project)
  await reader.goto(pinned.href)
  await reader.getByText(rightText, { exact: true }).waitFor()
  await reader.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })))
  await reader.getByText(leftText, { exact: true }).waitFor({ state: "hidden" })
  await reader.getByText(rightText, { exact: true }).waitFor({ state: "hidden" })
  await owner.reload()
  await button(owner, "Remove access for " + colleague.name).click()
  await button(owner, "Remove access for " + colleague.name).waitFor({ state: "hidden" })
  const refresh = reader.waitForResponse(response => response.url() === pinned.href && response.request().isNavigationRequest())
  await reader.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })))
  assert.equal((await refresh).status(), 404)
  await reader.getByText(leftText, { exact: true }).waitFor({ state: "detached" })
  await reader.getByText(rightText, { exact: true }).waitFor({ state: "detached" })
  assert.equal((await reader.request.get(origin + left.path)).status(), 200)
  assert.equal((await reader.request.get(pinned.href)).status(), 404)
  assert.equal(await setProjectArchived(pool, right.scope, 1, true), "saved")
  const archived = await owner.request.get(pinned.href)
  assert.equal(archived.status(), 200)
  assert((await archived.text()).includes(rightText))
  assert.equal((await reader.request.get(pinned.href)).status(), 404)

  const duplicate = contractComparisonHref(organisationId, left.path, left.path)
  assert.equal((await owner.request.get(origin + duplicate)).status(), 404)
  const wrongWorkspace = contractComparisonHref(randomUUID(), left.path, right.path)
  assert.equal((await owner.request.get(origin + wrongWorkspace)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
