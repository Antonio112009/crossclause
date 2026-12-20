// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft, targetTitle } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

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
  assert(await createProject(pool, scope, scope.projectId, "Clause hierarchy fixture"))
  assert(await createContract(pool, scope, "Synthetic nested contract"))
  const original = structuredClone(readDraft(null))
  for (const id of original.order) {
    original.clauses[id].content = [{ type: "paragraph",
      content: [{ type: "text", text: targetTitle(id, original.clauses) + " fixture text." }] }]
  }
  original.clauses.payment.content[0].content.push({ type: "reference", attrs: { target: "acceptance" } })
  const [seventh, eighth, firstChild, secondChild] = Array.from({ length: 4 }, () => "clause-" + randomUUID())
  for (const [id, title, parent] of [[seventh, "Notices"], [eighth, "Disputes"], [firstChild, "Process", eighth], [secondChild, "Fees", eighth]]) {
    original.order.push(id)
    original.clauses[id] = { type: "doc", attrs: { title, ...(parent && { parent }) },
      content: [{ type: "paragraph", content: [{ type: "text", text: title + " apply under this agreement." }] }] }
  }
  original.clauses[secondChild].content[0].content.push({ type: "reference", attrs: { target: "payment" } })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const href = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(href)
  const canvas = page.getByTestId("canvas")
  const acceptance = canvas.locator("[data-clause=acceptance]")
  const reference = canvas.locator("[data-clause=payment] [data-reference=acceptance]")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const dialog = page.getByRole("dialog", { name: "Review renumbered references" })
  const payment = outline.getByRole("button", { name: /Fees and payment$/ })
  const target = outline.getByRole("button", { name: /Delivery and acceptance$/ })
  const box = await target.boundingBox()
  await payment.hover()
  await page.mouse.down()
  await page.mouse.move(box.x + 25, box.y + 3, { steps: 4 })
  assert.equal(await outline.locator("[data-move-clause=acceptance]").getAttribute("data-drop-number"), "3")
  assert.equal(await outline.locator("[data-move-clause=acceptance]").getAttribute("data-drop-side"), "before")
  await page.mouse.up()
  await dialog.waitFor()
  assert.deepEqual(await dialog.locator("[data-pending-number]").allInnerTexts(), ["Clause 4", "Clause 3"])
  const row = dialog.getByRole("listitem").filter({ hasText: "8.2. Fees" })
  assert.equal(await row.locator("del").innerText(), "Clause 4")
  assert.equal(await row.locator("ins").innerText(), "Clause 3")
  assert.equal((await readContract(pool, scope)).revision, 2)
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
  assert.equal(await reference.textContent(), "Clause 3")
  await payment.click()
  await button(outline, "Move selected clause up").press("Enter")
  await dialog.waitFor()
  await page.keyboard.press("Enter")
  await dialog.waitFor({ state: "hidden" })
  const saved = async () => {
    await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
    return readContract(pool, scope)
  }
  assert.equal(await reference.textContent(), "Clause 4")
  assert.equal((await saved()).draft.order[2], "payment")
  assert.match(await payment.innerText(), /^03/)
  const linked = canvas.locator("[data-reference=payment]")
  assert.equal(await linked.innerText(), "Clause 3")
  await linked.click()
  const inspector = page.getByRole("complementary", { name: "Reference inspector" })
  await inspector.getByRole("heading", { name: "Fees and payment" }).waitFor()
  await button(inspector, "Close inspector").click()
  await button(page, "Undo").click()
  assert.deepEqual((await saved()).draft, original)
  assert.equal(await reference.textContent(), "Clause 3")
  const from = canvas.locator("[data-clause=payment] h3")
  const to = acceptance.locator("h3")
  await from.dragTo(to, { targetPosition: { x: 15, y: 2 } })
  await dialog.waitFor()
  await button(dialog, "Move clause").click()
  assert.equal((await saved()).draft.order[2], "payment")
  await page.reload()
  await reference.waitFor()
  assert.equal(await reference.innerText(), "Clause 4")
  await payment.click()
  await button(outline, "Move selected clause down").click()
  await dialog.waitFor()
  await canvas.locator(".tiptap").evaluate(node => {
    node.editor.commands.insertContentAt(2, "Updated draft. ")
  })
  await dialog.getByRole("alert").waitFor()
  assert(await button(dialog, "Move clause").isDisabled())
  await page.keyboard.press("Enter")
  assert(await dialog.isVisible())
  await button(dialog, "Cancel").click()
  const changed = await saved()
  assert.equal(changed.draft.order[2], "payment")
  assert.match(changed.draft.clauses.definitions.content[0].content[0].text, /Updated draft/)
  await page.goto(href + "?revision=2")
  await reference.waitFor()
  assert.equal(await button(outline, "Move selected clause up").count(), 0)
  await from.dragTo(to, { targetPosition: { x: 15, y: 2 } })
  assert.equal(await dialog.count(), 0)
  assert.equal((await readContract(pool, scope)).revision, changed.revision)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
