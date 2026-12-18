// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { addClause, readDraft, references } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const linked = "referral period"
const title = "Supplemental calculation"
const firstText = "Business Day means a banking day."
const nextText = "The parties count from the following day."
const removed = `clause-${randomUUID()}`
const retiredTerm = `business-day:${removed}`

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const scope = {
    organisationId: new URL(organisation).pathname.split("/")[2],
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(),
    contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for clause merges"))
  assert(await createContract(pool, scope, "Synthetic merge agreement"))
  const original = addClause(readDraft(null), "definitions", removed, title)
  original.clauses.definitions.content = [{ type: "paragraph", content: [{ type: "text", text: firstText }] }]
  original.clauses[removed].content = [{ type: "paragraph", content: [{ type: "text", text: nextText, marks: [{ type: "bold" }] }] }]
  original.clauses.acceptance.content = [{ type: "paragraph", content: [{ type: "reference", attrs: { target: removed, wording: linked } }] }]
  original.clauses.termination.content = [{ type: "paragraph", content: [{ type: "reference", attrs: { target: retiredTerm } }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const href = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(href)
  const canvas = page.getByTestId("canvas")
  const first = canvas.locator("[data-clause=definitions]")
  const second = canvas.locator(`[data-clause="${removed}"]`)
  const trigger = button(page, "Merge with next clause")
  const dialog = page.getByRole("dialog", { name: "Merge with next clause", exact: true })
  const begin = async (viaCommands = false) => {
    await first.getByText(firstText, { exact: true }).click()
    if (viaCommands) {
      await page.keyboard.press("Control+k")
      const search = page.getByRole("searchbox", { name: "Search commands, clauses and tabs", exact: true })
      await search.fill("merge with next")
      await search.press("Enter")
    } else await trigger.click()
    await dialog.getByText("1 link points to the second clause", { exact: true }).waitFor()
    await dialog.getByText("Defined-term links to the second clause need review after merging.", { exact: true }).waitFor()
  }
  const saved = () => page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()

  await begin()
  await dialog.getByRole("radio", { name: "Leave links unresolved for review" }).press("Escape")
  await dialog.waitFor({ state: "hidden" })
  assert.equal((await readContract(pool, scope)).revision, 2)
  await begin()
  await button(dialog, "Merge clauses").click()
  await second.waitFor({ state: "detached" })
  await saved()
  const unresolved = (await readContract(pool, scope)).draft
  assert.deepEqual(unresolved.order, original.order.filter(id => id !== removed))
  assert.deepEqual(references(unresolved.clauses.acceptance), [removed])
  assert.deepEqual(references(unresolved.clauses.termination), [retiredTerm])
  assert.deepEqual(await first.locator("p").allTextContents(), [firstText, nextText])
  assert.equal(await first.locator("p > strong").textContent(), nextText)

  await button(page, "Undo").click()
  await second.getByRole("heading", { name: /Supplemental calculation/ }).waitFor()
  await saved()
  assert.deepEqual((await readContract(pool, scope)).draft.order, original.order)
  assert.equal(await first.getByText(nextText, { exact: true }).count(), 0)

  await begin(true)
  await dialog.getByRole("radio", { name: "Redirect clause links to the combined clause" }).check()
  await button(dialog, "Merge clauses").click()
  await saved()
  const redirected = await readContract(pool, scope)
  assert.deepEqual(references(redirected.draft.clauses.acceptance), ["definitions"])
  assert.equal(redirected.draft.clauses.acceptance.content[0].content[0].attrs.wording, linked)
  assert.deepEqual(references(redirected.draft.clauses.termination), [retiredTerm])

  await page.goto(href + "?revision=2")
  await second.getByRole("heading", { name: /Supplemental calculation/ }).waitFor()
  assert.equal(await trigger.count(), 0)
  await page.goto(href + `?revision=${redirected.revision}`)
  await first.getByText(nextText, { exact: true }).waitFor()
  assert.equal(await second.count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
