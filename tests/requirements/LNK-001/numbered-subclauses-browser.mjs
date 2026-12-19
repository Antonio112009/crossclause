// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { readDraft, referenceRelationships } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const wording = "Use clause 1.1.1 and clause 2.1.1. Check clause 1.1 to clause 1.1.1; clause 1.1.9; and clause 1.1 of Schedule 3."

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test",
    password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project for numbered subclauses"))
  assert(await createContract(pool, scope, "Synthetic textual references"))
  const draft = structuredClone(readDraft(null))
  draft.clauses.services.attrs = { parent: "definitions" }
  draft.clauses.acceptance.attrs = { parent: "services" }
  draft.clauses.payment.content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const href = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`
  const editor = page.getByTestId("canvas").locator(".tiptap")
  const selection = () => editor.evaluate(element => element.editor.state.selection.toJSON())
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const possible = inspector.getByRole("region", { name: "Possible references from the wording", exact: true })
  const select = title => outline.getByRole("button", { name: new RegExp(title + "$") }).click()
  const destination = "Delivery and acceptance"

  async function inspect(number) {
    await editor.getByText(wording, { exact: true }).waitFor()
    const candidate = button(possible, `Clause ${number} ${destination}`)
    await candidate.waitFor()
    assert.equal(await possible.getByRole("button").count(), 1)
    assert.equal(await candidate.getAttribute("data-target"), "acceptance")
    const before = await selection()
    await candidate.press("Enter")
    await inspector.getByRole("heading", { name: destination, exact: true }).waitFor()
    await inspector.getByText("Clause " + number, { exact: true }).waitFor()
    assert.equal(await button(inspector, "Edit this reference").count(), 0)
    await button(inspector, "Close inspector").click()
    await candidate.waitFor()
    await page.waitForFunction(() => document.activeElement?.dataset.target === "acceptance")
    assert.deepEqual(await selection(), before)
    await inspector.getByText("No outgoing references.", { exact: true }).waitFor()
  }

  await page.goto(href + "?clause=payment")
  await select("Fees and payment")
  await inspect("1.1.1")
  assert.equal((await readContract(pool, scope)).revision, 2)

  await select("Definitions")
  await button(outline, "Move selected clause down").click()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await select("Fees and payment")
  await inspect("2.1.1")
  const current = await readContract(pool, scope)
  assert.equal(current.revision, 3)
  assert.equal(current.draft.order[0], "payment")
  assert.deepEqual(current.draft.clauses.payment, draft.clauses.payment)
  assert.equal(referenceRelationships(current.draft.clauses.payment).size, 0)

  await page.goto(href + "?revision=2&clause=payment")
  await select("Fees and payment")
  await inspect("1.1.1")
  assert.deepEqual((await readContract(pool, scope, 2)).draft, draft)
  assert.equal((await readContract(pool, scope)).revision, 3)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
