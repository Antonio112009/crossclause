// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (target, name) => target.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })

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
  assert(await createProject(pool, scope, scope.projectId, "Keyboard editing fixture"))
  assert(await createContract(pool, scope, "Synthetic keyboard agreement"))

  const wording = "Defined delivery."
  const destination = "A delivery milestone."
  const initial = structuredClone(readDraft(null))
  initial.clauses.definitions.content = [paragraph(wording)]
  initial.clauses.services.content = [paragraph(destination)]
  initial.clauses.confidentiality.content = [{ type: "paragraph", content: [
    { type: "text", text: "The service record relates to " },
    { type: "reference", attrs: { target: "payment" } },
  ] }]
  const seeded = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: initial })
  assert.equal(seeded.status, "saved")
  const original = (await readContract(pool, scope)).draft

  const agreement = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(agreement)
  const canvas = page.getByTestId("canvas")
  const editor = canvas.locator(".tiptap")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const choose = title => outline.getByRole("button", { name: new RegExp(title + "$") }).click()
  const clause = id => canvas.locator('[data-clause="' + id + '"]')
  const reference = clause("confidentiality").locator('[data-reference="payment"]')
  const saved = async () => {
    await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
    return readContract(pool, scope)
  }
  const waitForPosition = (anchor, head, empty) => page.waitForFunction(expected => {
    const selection = document.querySelector(".canvas .tiptap")?.editor?.state.selection
    if (!selection || selection.empty !== expected.empty) return false
    const clauseId = position => {
      for (let depth = position.depth; depth > 0; depth--) {
        if (position.node(depth).type.name === "clause") return position.node(depth).attrs.id
      }
      return null
    }
    return clauseId(selection.$anchor) === expected.anchor && clauseId(selection.$head) === expected.head
  }, { anchor, head, empty })

  await choose("Definitions")
  await waitForPosition("definitions", "definitions", true)
  for (const _ of wording) await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await waitForPosition("services", "services", true)
  await page.keyboard.press("ArrowLeft")
  await waitForPosition("definitions", "definitions", true)
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Shift+ArrowRight")
  await waitForPosition("definitions", "services", false)
  assert.equal((await readContract(pool, scope)).revision, seeded.revision)

  await page.keyboard.press("ArrowRight")
  await waitForPosition("services", "services", true)
  await page.keyboard.press("Enter")
  await clause("services").locator(".clause-body p").nth(1).waitFor()
  await page.keyboard.insertText("New paragraph wording.")
  await clause("services").getByText(/New paragraph wording\./).waitFor()
  const edited = await saved()
  assert.deepEqual(edited.draft.order, original.order)
  assert.equal(edited.draft.clauses.services.content.length, 2)
  await button(page, "Undo").click()
  await clause("services").getByText(/New paragraph wording\./).waitFor({ state: "hidden" })
  if (await clause("services").locator(".clause-body p").count() === 2) await button(page, "Undo").click()
  const restored = await saved()
  assert.deepEqual(restored.draft, original)

  await choose("Scope of services")
  for (const [shortcut, tag] of [["ControlOrMeta+Shift+7", "ol"], ["ControlOrMeta+Shift+8", "ul"]]) {
    const list = clause("services").locator(tag + " > li").getByText(destination, { exact: true })
    await page.keyboard.press(shortcut)
    await list.waitFor()
    await page.keyboard.press(shortcut)
    await list.waitFor({ state: "hidden" })
    await clause("services").locator(".clause-body > p").getByText(destination, { exact: true }).waitFor()
  }
  assert.deepEqual((await saved()).draft, original)

  assert.equal(await reference.textContent(), "Clause 4")
  await choose("Delivery and acceptance")
  await button(outline, "Add clause").click()
  const title = "Readiness evidence"
  await outline.getByLabel("Clause title", { exact: true }).fill(title)
  await button(outline, "Add").click()
  const added = canvas.getByRole("heading", { name: "4. " + title, exact: true })
  await added.waitFor()
  const addedId = await added.locator("..").getAttribute("data-clause")
  assert.match(addedId, /^clause-/)
  await waitForPosition(addedId, addedId, true)
  assert.equal(await reference.textContent(), "Clause 5")
  const inserted = await saved()
  const expectedOrder = [...original.order.slice(0, 3), addedId, ...original.order.slice(3)]
  assert.deepEqual(inserted.draft.order, expectedOrder)
  assert.deepEqual(inserted.draft.clauses.payment, original.clauses.payment)

  await choose("Fees and payment")
  await button(outline, "Remove selected clause").click()
  const removal = page.getByRole("dialog", { name: "Review links before removing a clause", exact: true })
  await removal.getByText("Direct reference will remain unresolved", { exact: true }).waitFor()
  await button(removal, "Cancel").click()
  assert.equal((await readContract(pool, scope)).revision, inserted.revision)
  assert.equal(await reference.textContent(), "Clause 5")
  await button(outline, "Remove selected clause").click()
  await button(removal, "Remove clause").click()
  await canvas.locator('[data-reference="payment"][data-unresolved="true"]').waitFor()
  const withoutTarget = await saved()
  assert.deepEqual(withoutTarget.draft.order, expectedOrder.filter(id => id !== "payment"))

  await button(page, "Undo").click()
  await canvas.getByRole("heading", { name: "5. Fees and payment", exact: true }).waitFor()
  assert.equal(await reference.getAttribute("data-unresolved"), null)
  assert.equal(await reference.textContent(), "Clause 5")
  assert.deepEqual((await saved()).draft, inserted.draft)

  await page.goto(agreement + "?revision=" + seeded.revision)
  await canvas.getByRole("heading", { name: "4. Fees and payment", exact: true }).waitFor()
  assert.equal(await reference.textContent(), "Clause 4")
  assert.equal(await added.count(), 0)
  assert.equal(await button(outline, "Add clause").count(), 0)
  assert.equal(await editor.getAttribute("contenteditable"), "false")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
