// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const prompts = ["What have the parties agreed to deliver?", "How will the parties show the work is complete?",
  "What should happen if a deadline is missed?"]
const [, evidence] = prompts
const support = "Who will handle problems found after the work is accepted?"
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...scope, contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Quiet guidance project"))
  assert(await createContract(pool, scope, "Quiet draft"))
  assert(await createContract(pool, other, "Second draft"))
  const { draft: linkedDraft } = await readContract(pool, other)
  const [agreedScope] = linkedDraft.order
  const [payment, removed] = [0, 1].map(() => "clause-" + randomUUID())
  const paragraph = targets => ({ type: "paragraph", content: [{ type: "text", text: "See " },
    ...targets.map(target => ({ type: "reference", attrs: { target } }))] })
  linkedDraft.order.push(payment)
  linkedDraft.clauses[agreedScope] = { type: "doc", attrs: { title: "Scope" }, content: [paragraph([agreedScope, removed, payment])] }
  linkedDraft.clauses[payment] = { type: "doc", attrs: { title: "Payment" }, content: [{ type: "paragraph" }] }
  assert.equal((await saveContract(pool, other, { requestId: randomUUID(), base: 1, draft: linkedDraft })).status, "saved")
  const project = `${workspace}/projects/${scope.projectId}`
  const contract = `${project}/contracts/${scope.contractId}`

  const panel = page.locator("details.drafting-questions")
  const current = panel.locator(":scope > .drafting-question")
  const level = panel.getByLabel("Guidance level", { exact: true })
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const isOpen = () => panel.evaluate(element => element.open)
  const saved = async revision => {
    await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
    const deadline = Date.now() + 7500
    for (;;) {
      const stored = await readContract(pool, scope)
      if (stored.revision >= revision) return stored
      assert(Date.now() < deadline, `revision ${revision} was not saved`)
      await page.waitForTimeout(50)
    }
  }

  await page.goto(contract)
  await current.getByText(prompts[0], { exact: true }).waitFor()
  assert.equal(await button(panel, "Go to Acceptance").count(), 0)

  // A closed panel follows the outline without opening or taking the caret out of the text.
  await panel.getByText("Drafting questions", { exact: true }).click()
  await button(outline, "Rename selected clause").click()
  await outline.getByLabel("Clause title", { exact: true }).fill("Acceptance")
  await button(outline, "Save title").click()
  await saved(2)
  const editor = page.getByTestId("canvas").locator(".tiptap")
  await editor.locator(".clause-body > p").first().click()
  await page.keyboard.type("The team delivers the work.")
  await saved(3)
  assert.equal(await isOpen(), false)
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("tiptap")), true)
  await panel.getByText("Drafting questions", { exact: true }).click()
  await current.getByText(evidence, { exact: true }).waitFor()
  await button(current, "Go to Acceptance").waitFor()

  // A second matching clause makes the link ambiguous as soon as it is added.
  await button(outline, "Add clause").click()
  await outline.getByLabel("Clause title", { exact: true }).fill("Приёмка")
  await button(outline, "Add").click()
  await button(panel, "Go to Acceptance").waitFor({ state: "detached" })
  const draft = await saved(4)
  assert.equal(draft.draft.order.length, 2)

  await level.selectOption("Deep Review")
  await button(panel, "Interview entire draft").click()
  await panel.getByRole("status").filter({ hasText: /^5 questions left$/ }).waitFor()
  await panel.getByText("Upcoming questions (4)", { exact: true }).click()
  await panel.getByRole("listitem").filter({ hasText: support }).waitFor()
  await button(panel, "Return to question list").click()

  await level.selectOption("Essential")
  for (const prompt of prompts.slice(0, 2)) {
    await current.getByText(prompt, { exact: true }).waitFor()
    await current.getByText("Record a decision", { exact: true }).click()
    await button(current, "Defer").click()
  }
  await panel.getByText(/^No essential questions remain\./).waitFor()
  await panel.getByText("Saved decisions (2)", { exact: true }).waitFor()

  await level.selectOption("Silent")
  await current.waitFor({ state: "hidden" })
  await page.goto(`${project}/contracts/${other.contractId}`)
  await current.getByText(prompts[0], { exact: true }).waitFor()
  assert.equal(await level.inputValue(), "Balanced")
  const passages = current.getByRole("list", { name: "Linked passages to review", exact: true }).getByRole("button")
  assert.deepEqual((await passages.allTextContents()).map(text => text.trim()), ["Inspect Clause 2 · Payment"])
  await page.goto(contract)
  await button(panel, "Show open questions").waitFor()
  assert.equal(await level.inputValue(), "Silent")
  await panel.getByText("Drafting questions", { exact: true }).click()

  const { revision } = await readContract(pool, scope)
  await page.goto(contract + "/versions")
  await page.getByLabel(`Snapshot name for revision ${revision}`, { exact: true }).fill("Quiet review")
  await button(page, "Save snapshot").click()
  const row = page.locator(".snapshot-version").filter({ has: page.getByText("Quiet review", { exact: true }) })
  await button(row, "Submit for review").click()
  await row.getByText("Awaiting review", { exact: true }).waitFor()
  await row.getByText("Open and deferred drafting questions (3)", { exact: true }).click()
  for (const prompt of prompts) await row.getByText(prompt, { exact: true }).waitFor()
  await row.getByText("Approve internally", { exact: true }).waitFor()
  assert.equal(await row.getByText(support, { exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
