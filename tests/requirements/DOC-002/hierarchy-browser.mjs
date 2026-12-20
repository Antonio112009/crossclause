// SPDX-License-Identifier: AGPL-3.0-only
import { chooseDocumentView } from "../../browser/document-view.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { clauseOutline } from "../../../src/lib/clause-hierarchy.ts"
import { readDraft, targetTitle } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, duplicateContractSnapshot, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const heading = "Delivery and acceptance"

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
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const href = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(href)
  const canvas = page.getByTestId("canvas")
  const acceptance = canvas.locator("[data-clause=acceptance]")
  const reference = canvas.locator("[data-clause=payment] [data-reference=acceptance]")
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const choose = title => outline.getByRole("button", { name: new RegExp(title + "$") }).click()
  const nest = button(outline, "Nest selected clause under previous clause")
  const showNumber = number => acceptance.getByRole("heading", { name: number + ". " + heading, exact: true }).waitFor()
  const saved = async () => {
    await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
    return readContract(pool, scope)
  }

  await choose("Scope of services")
  await nest.click()
  await button(page, "Move clause").click()
  await choose(heading)
  await nest.click()
  await button(page, "Move clause").click()
  await showNumber("1.2")
  await nest.click()
  await button(page, "Move clause").click()
  await showNumber("1.1.1")
  assert.equal(await reference.textContent(), "Clause 1.1.1")
  const firstRevision = await saved()
  assert.equal(firstRevision.draft.clauses.acceptance.attrs.parent, "services")

  await chooseDocumentView(page, "Structure")
  const structure = page.getByRole("region", { name: "Contract structure", exact: true })
  const move = button(structure, "Move Definitions down")
  await move.focus()
  await page.keyboard.press("Enter")
  await button(page, "Move clause").click()
  await structure.getByRole("button", { name: "2.1.1 " + heading, exact: true }).waitFor()
  await chooseDocumentView(page, "Write")
  await showNumber("2.1.1")
  assert.equal(await reference.textContent(), "Clause 2.1.1")
  await reference.click()
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  await inspector.getByRole("heading", { name: heading, exact: true }).waitFor()
  await button(inspector, "Close inspector").click()
  const moved = await saved()
  assert.deepEqual(moved.draft.order.slice(0, 4), ["payment", "definitions", "services", "acceptance"])

  await choose("Scope of services")
  await button(outline, "Promote selected clause").click()
  await button(page, "Move clause").click()
  await showNumber("3.1")
  assert.equal(await reference.textContent(), "Clause 3.1")
  await saved()
  await button(page, "Undo").click()
  await showNumber("2.1.1")
  assert.deepEqual((await saved()).draft, moved.draft)

  await choose("Definitions")
  await button(outline, "Remove selected clause").click()
  await showNumber("2.1")
  assert.equal(await reference.textContent(), "Clause 2.1")
  const removed = await saved()
  assert.deepEqual(removed.draft.order.slice(0, 3), ["payment", "services", "acceptance"])
  assert.equal(clauseOutline(removed.draft).get("services").parent, null)
  await button(page, "Undo").click()
  await showNumber("2.1.1")
  assert.deepEqual((await saved()).draft, moved.draft)

  await page.goto(href + "?revision=" + firstRevision.revision)
  await showNumber("1.1.1")
  assert.equal(await reference.textContent(), "Clause 1.1.1")
  assert.equal(await nest.count(), 0)
  const pinned = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: moved.revision, name: "Nested wording" })
  assert(pinned)
  const printHref = href + "/versions/" + pinned.id + "/print"
  const print = await page.request.get(printHref + "/content")
  assert.equal(print.status(), 200)
  const markup = await print.text()
  assert(markup.includes('<section id="clause-acceptance"><h4>2.1.1. Delivery and acceptance</h4>'))
  assert(markup.includes('<a href="#clause-acceptance">Clause 2.1.1</a>'))
  const word = await page.request.get(printHref + "/word")
  assert.equal(word.status(), 200)
  const files = await mkdtemp(join(tmpdir(), "crossclause-hierarchy-"))
  try {
    const file = join(files, "proof.docx")
    await writeFile(file, await word.body())
    const xml = execFileSync("unzip", ["-p", file, "word/document.xml"], { encoding: "utf8" })
    assert.match(xml, /<w:pStyle w:val="Heading3"\/><\/w:pPr><w:bookmarkStart[^>]*w:name="cc_acceptance"/)
    assert.match(xml, /<w:hyperlink\b[^>]*w:anchor="cc_acceptance"[^>]*>.*?<w:t[^>]*>Clause 2\.1\.1<\/w:t>/)
  } finally {
    await rm(files, { recursive: true, force: true })
  }

  const copyId = randomUUID()
  assert(await duplicateContractSnapshot(pool, scope, { snapshotId: pinned.id, copyId, title: "Synthetic nested copy" }))
  const copy = await readContract(pool, { ...scope, contractId: copyId })
  assert.equal(clauseOutline(copy.draft).get(copy.draft.order[3]).number, "2.1.1")
  assert.equal(copy.draft.clauses[copy.draft.order[0]].content[0].content[1].attrs.target, copy.draft.order[3])

  await page.goto(href)
  await choose("Definitions")
  await canvas.locator(".tiptap").evaluate(root => {
    root.editor.state.doc.forEach((node, at) => {
      if (node.attrs.id === "definitions") root.editor.commands.setTextSelection(at + 2 + "Definitions ".length)
    })
  })
  await button(page, "Split clause").click()
  const split = page.getByRole("dialog", { name: "Split clause", exact: true })
  await split.getByLabel("New clause title").fill("Additional definitions")
  await button(split, "Split at caret").click()
  await canvas.getByRole("heading", { name: "3. Additional definitions", exact: true }).waitFor()
  await showNumber("2.1.1")
  const divided = await saved()
  assert.equal(targetTitle(divided.draft.order[4], divided.draft.clauses), "Additional definitions")
  await button(page, "Undo").click()
  await canvas.getByRole("heading", { name: "3. Additional definitions", exact: true }).waitFor({ state: "detached" })
  assert.deepEqual((await saved()).draft, moved.draft)

  await choose("Fees and payment")
  await button(page, "Merge with next clause").click()
  const merge = page.getByRole("dialog", { name: "Merge with next clause", exact: true })
  await button(merge, "Merge clauses").click()
  await showNumber("1.1.1")
  assert.equal(await reference.textContent(), "Clause 1.1.1")
  const merged = await saved()
  assert.deepEqual(merged.draft.order.slice(0, 3), ["payment", "services", "acceptance"])
  assert.equal(merged.draft.clauses.services.attrs.parent, "payment")
  await button(page, "Undo").click()
  await showNumber("2.1.1")
  assert.deepEqual((await saved()).draft, moved.draft)

  await choose(heading)
  const openInput = "[[Inspection period]] "
  await page.keyboard.insertText(openInput)
  await acceptance.getByText(/^\[\[Inspection period\]\]/).waitFor()
  const changed = await saved()
  const checked = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: changed.revision, name: "Nested review" })
  assert(checked)
  await page.goto(href + "/versions?compare=" + changed.revision + "&against=" + firstRevision.revision)
  const comparedClause = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: heading }) })
  await comparedClause.getByRole("heading", { name: "Clause 1.1.1 in revision " + firstRevision.revision, exact: true }).waitFor()
  await comparedClause.getByRole("heading", { name: "Clause 2.1.1 in revision " + changed.revision, exact: true }).waitFor()
  await page.goto(href + "/checks?snapshot=" + checked.id)
  const finding = page.getByRole("link", { name: "Open 2.1.1. " + heading + " in revision " + changed.revision, exact: true })
  await finding.waitFor()
  const destination = new URL(await finding.getAttribute("href"), workspace)
  assert.equal(destination.searchParams.get("clause"), "acceptance")
  assert.equal(destination.searchParams.get("revision"), String(changed.revision))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
