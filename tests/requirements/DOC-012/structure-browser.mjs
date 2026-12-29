// SPDX-License-Identifier: AGPL-3.0-only
import { chooseDocumentView, viewButton, viewMenu } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

const structure = page => page.getByRole("region", { name: "Contract structure", exact: true })
const firstName = "Engagement and main agreement"
const secondName = "Scope and deliverables"

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage({ viewport: { width: 780, height: 900 } })
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Structure view fixture"))
  assert(await createContract(pool, scope, "Synthetic structure agreement", { id: "sow", version: 1 }))
  const initial = await readContract(pool, scope)
  const draft = structuredClone(initial.draft)
  const [first, second] = draft.order
  const phrase = "The parties will agree the report format."
  draft.clauses[first].content = [
    { type: "paragraph", content: [{ type: "text", text: phrase }] },
    { type: "paragraph", content: [{ type: "reference", attrs: { target: second } }] },
  ]
  draft.clauses[second].content = [{ type: "paragraph", content: [{ type: "text", text: "The scope is fixed." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  const paragraph = canvas.getByText(phrase, { exact: true })
  await paragraph.click()
  await paragraph.selectText()
  await owner.waitForFunction(text => {
    const state = document.querySelector(".tiptap")?.editor?.state
    return state && state.doc.textBetween(state.selection.from, state.selection.to) === text &&
      document.getSelection()?.toString() === text
  }, phrase)
  await chooseDocumentView(owner, "Structure")
  await structure(owner).getByRole("button", { name: /1 Engagement and main agreement 1 reference/ }).waitFor()
  assert.equal(await canvas.getAttribute("inert"), "")
  await chooseDocumentView(owner, "Write")
  await paragraph.waitFor()
  await owner.waitForFunction(text => document.getSelection()?.toString() === text, phrase)
  assert.equal((await readContract(pool, scope)).revision, 2)

  await chooseDocumentView(owner, "Read")
  await chooseDocumentView(owner, "Structure")
  await structure(owner).getByRole("button", { name: /2 Scope and deliverables/ }).click()
  await canvas.getByText("The scope is fixed.", { exact: true }).waitFor()
  await viewButton(owner, "Read").waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)

  await chooseDocumentView(owner, "Structure")
  const move = button(structure(owner), "Move " + secondName + " up")
  await move.focus()
  await owner.keyboard.press("Enter")
  await owner.getByRole("dialog", { name: "Review renumbered references" }).waitFor()
  await owner.keyboard.press("Enter")
  const firstRow = structure(owner).getByRole("listitem").first()
  await firstRow.getByRole("button", { name: /1 Scope and deliverables/ }).waitFor()
  assert(await button(firstRow, "Move " + secondName + " up").isDisabled())
  await owner.waitForFunction(() => document.activeElement?.textContent?.includes("Scope and deliverables"))
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const moved = await readContract(pool, scope)
  assert.equal(moved.revision, 3)
  assert.deepEqual(moved.draft.order.slice(0, 2), [second, first])
  assert.deepEqual(moved.draft.clauses, (await readContract(pool, scope, 2)).draft.clauses)
  await chooseDocumentView(owner, "Write")
  const reference = canvas.locator("[data-reference]").filter({ hasText: /clause 1/i })
  await reference.waitFor()
  assert.equal(await reference.getAttribute("data-reference"), second)
  await reference.click()
  await owner.getByRole("complementary", { name: "Reference inspector" })
    .getByRole("heading", { name: secondName, exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)

  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Structure Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract + "?revision=2")
  await chooseDocumentView(reader, "Structure")
  await structure(reader).getByRole("button", { name: /1 Engagement and main agreement/ }).waitFor()
  assert.equal(await structure(reader).getByRole("button", { name: /^Move / }).count(), 0)
  await viewButton(reader, "Structure").click()
  assert.equal(await viewMenu(reader).getByRole("menuitemradio", { name: "Write", exact: true }).count(), 0)
  await reader.keyboard.press("Escape")
  await structure(reader).getByRole("button", { name: /2 Scope and deliverables/ }).click()
  await viewButton(reader, "Read").waitFor()
  await reader.getByTestId("canvas").getByText("The scope is fixed.", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
