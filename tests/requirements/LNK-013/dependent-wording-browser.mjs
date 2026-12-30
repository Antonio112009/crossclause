// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { chooseDocumentView } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const screenshots = process.env.CROSSCLAUSE_DEPENDENCY_SCREENSHOTS
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
const text = value => ({ type: "text", text: value })
const paragraph = (...content) => ({ type: "paragraph", content })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Dependent wording fixture"))
  assert(await createContract(pool, scope, "Synthetic payment agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [fees, terms, invoices, late, suspension] = Array.from({ length: 5 }, () => `clause-${randomUUID()}`)
  draft.order = [...draft.order.slice(0, 3), fees, terms, invoices, late, suspension]
  const bodies = { [fees]: "Fees and payment", [terms]: "Payment terms", [invoices]: "Invoices", [late]: "Late payment", [suspension]: "Suspension" }
  for (const [id, title] of Object.entries(bodies)) {
    draft.clauses[id] = { type: "doc", attrs: { title, ...([terms, invoices, late].includes(id) && { parent: fees }) },
      content: [paragraph(text(`Synthetic wording about ${title.toLowerCase()}.`))] }
  }
  for (const id of Object.keys(draft.clauses)) if (!draft.order.includes(id)) delete draft.clauses[id]
  const sentence = "Interest does not accrue while an invoice is disputed in good faith"
  draft.clauses[late].content = [paragraph(text(`${sentence}, and the Supplier will continue the Services.`))]
  draft.clauses[suspension].content = [paragraph(text("The Supplier may suspend work under "), { type: "reference", attrs: { target: late } }, text("."))]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const contract = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`
  await page.goto(contract)

  const canvas = page.getByTestId("canvas")
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const passages = inspector.getByRole("region", { name: "Dependent wording", exact: true })
  const passage = passages.getByRole("group", { name: "Clause 4.1 · Exception", exact: true })
  const marked = canvas.locator("[data-dependency]")
  const markedText = async () => (await marked.allTextContents()).join("")
  const saved = () => page.locator(".save-status").filter({ hasText: /^\s*Saved/ }).waitFor()
  const select = words => canvas.locator(".tiptap").evaluate((element, words) => {
    const { editor } = element
    let from
    editor.state.doc.descendants((node, position) => {
      const index = node.isTextblock ? node.textContent.indexOf(words) : -1
      if (index >= 0) from ??= position + 1 + index
    })
    editor.commands.focus()
    editor.commands.setTextSelection({ from, to: from + words.length })
  }, words)
  await outline.getByRole("button", { name: /Late payment$/ }).click()

  // The dialog explains what to select, then offers every clause except the one that holds the words.
  const dialog = page.getByRole("dialog", { name: "Mark dependent wording", exact: true })
  await button(page, "Mark dependent wording").click()
  await dialog.getByRole("alert").getByText("Select words within one paragraph first.", { exact: true }).waitFor()
  await page.keyboard.press("Escape")
  await select(sentence)
  await button(page, "Mark dependent wording").click()
  await dialog.getByText(sentence, { exact: true }).waitFor()
  const destination = dialog.getByLabel("Depends on clause", { exact: true })
  const options = await destination.getByRole("option").allTextContents()
  assert(options.includes("4.1. Payment terms") && !options.some(option => option.includes("Late payment")))
  await destination.selectOption(terms)
  await dialog.getByLabel("Link type", { exact: true }).selectOption("exception")
  await capture(page, "1-dialog")
  await button(dialog, "Save dependency").click()
  await passage.getByText(sentence, { exact: true }).waitFor()
  assert.equal(await markedText(), sentence)

  // The passage is named on hover without a click.
  await marked.first().hover()
  const hint = page.locator(".reference-hint")
  await hint.getByText("Clause 4.1 · Payment terms", { exact: true }).waitFor()
  await hint.getByText("Exception", { exact: true }).waitFor()
  await capture(page, "2-marked")

  // Adjusting the span is one step, and undo restores the previous one.
  await select("Synthetic wording about invoices")
  await outline.getByRole("button", { name: /Late payment$/ }).click()
  await button(passage, "Use selected words").click()
  await passage.getByRole("alert").getByText("Select words within one paragraph of this clause first.", { exact: true }).waitFor()
  await select("Interest does not accrue")
  await button(passage, "Use selected words").click()
  await passage.getByText("Interest does not accrue", { exact: true }).waitFor()
  assert.equal(await markedText(), "Interest does not accrue")
  await button(page, "Undo").click()
  await passage.getByText(sentence, { exact: true }).waitFor()
  assert.equal(await markedText(), sentence)

  // A changed clause lists the dependent wording, and everything that relies on it in turn.
  await outline.getByRole("button", { name: /Payment terms$/ }).click()
  await page.keyboard.insertText("Changed. ")
  const impact = inspector.locator(".clause-impact")
  assert.deepEqual((await impact.getByRole("button").allInnerTexts()).map(card => card.replace(/\s*\n+\s*/g, " | ")), [
    "Clause 4.3 | Late payment | Dependent wording · Exception", "Clause 5 | Suspension | Via Late payment"])

  // The dependency reaches the saved draft and stays out of the client copy.
  await saved()
  await page.reload()
  await outline.getByRole("button", { name: /Late payment$/ }).click()
  await passage.getByText(sentence, { exact: true }).waitFor()
  const stored = await readContract(pool, scope)
  const wording = JSON.stringify(stored.draft.clauses[late])
  assert(wording.includes('"dependency"') && wording.includes(terms))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: stored.revision, name: "With a dependency" })
  assert(snapshot)
  for (const address of [`preview?revision=${stored.revision}`, `versions/${snapshot.id}/print/content`]) {
    const copy = await page.request.get(`${contract}/${address}`)
    assert.equal(copy.status(), 200)
    const copied = await copy.text()
    assert(copied.includes(sentence))
    assert.doesNotMatch(copied, /data-dependency|dependent-wording/)
  }
  assert.equal((await page.request.get(`${contract}/versions/${snapshot.id}/print/word`)).status(), 200)

  // The link map marks the dependency.
  await chooseDocumentView(page, "Link map")
  await button(page, "Edit impact").click()
  const relies = page.getByRole("region", { name: "Relies on", exact: true })
  await relies.getByText("Exception · Dependent wording", { exact: true }).waitFor()
  await relies.getByText("Payment terms", { exact: true }).waitFor()
  await capture(page, "3-map")
  await button(page.getByRole("region", { name: "Link map", exact: true }), "Back to the text").click()

  // Moving the destination asks for a review and changes no words.
  await outline.getByRole("button", { name: /Payment terms$/ }).click()
  await button(outline, "Move selected clause down").click()
  const review = page.getByRole("dialog", { name: "Review renumbered references", exact: true })
  const change = review.getByRole("listitem").filter({ hasText: sentence })
  await change.getByText("Dependent wording", { exact: true }).waitFor()
  assert.match(await change.innerText(), /Clause 4\.1 → Clause 4\.2/)
  await capture(page, "4-move")
  await button(review, "Cancel").click()

  // Removing the destination warns first. The passage then shows that it needs a new one.
  await button(page, "Remove selected clause").click()
  const removal = page.getByRole("dialog", { name: "Review links before removing a clause", exact: true })
  await removal.getByRole("listitem").filter({ hasText: /Late payment.*Dependent wording will remain unresolved/ }).waitFor()
  await capture(page, "5-remove")
  await button(removal, "Remove clause").click()
  await outline.getByRole("button", { name: /Late payment$/ }).click()
  const unresolved = passages.getByRole("group", { name: "Unresolved reference · Exception", exact: true })
  await unresolved.getByText("This clause was removed", { exact: true }).waitFor()
  assert.equal(await canvas.locator(".unresolved-wording").count(), 1)
  await capture(page, "6-unresolved")
  await button(page, "Undo").click()
  await outline.getByRole("button", { name: /Payment terms$/ }).waitFor()
  await outline.getByRole("button", { name: /Late payment$/ }).click()
  await passage.waitFor()

  // The destination and type can change, and the mark can be removed by itself.
  await button(passage, "Edit").click()
  const edit = page.getByRole("dialog", { name: "Change the dependency", exact: true })
  await edit.getByLabel("Depends on clause", { exact: true }).selectOption(invoices)
  await edit.getByLabel("Link type", { exact: true }).selectOption("obligation")
  await button(edit, "Save dependency").click()
  const changed = passages.getByRole("group", { name: "Clause 4.2 · Obligation dependency", exact: true })
  await button(changed, "Remove").click()
  await passages.waitFor({ state: "detached" })
  assert.equal(await marked.count(), 0)
  await canvas.getByText(`${sentence}, and the Supplier will continue the Services.`, { exact: true }).waitFor()
  await button(page, "Undo").click()
  await changed.waitFor()

  // A reader sees the passage without controls that change it.
  await chooseDocumentView(page, "Read")
  assert.equal(await marked.count(), 1)
  assert.equal(await button(page, "Use selected words").count(), 0)
  await chooseDocumentView(page, "Write")
  await saved()

  await page.goto(`${origin}/workspace`)
  await chooseLanguage(page, "ru")
  await page.locator("html[lang=ru]").waitFor()
  await page.goto(contract)
  await page.getByRole("button", { name: "Отметить зависимость", exact: true }).waitFor()
  await page.locator(".outline-item").filter({ hasText: "Late payment" }).click()
  await page.getByRole("region", { name: "Зависимая формулировка", exact: true }).waitFor()
  await capture(page, "7-ru")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole("button", { name: "Формат", exact: true }).click()
  await page.getByRole("menuitem", { name: "Отметить зависимость", exact: true }).waitFor()
  await capture(page, "8-phone")
} finally {
  await browser.close()
  await pool.end()
}
