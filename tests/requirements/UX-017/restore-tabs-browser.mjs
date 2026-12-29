// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { contractTabStorageKey } from "../../../src/lib/contract-tabs.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { chooseDocumentView, viewButton } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const tabs = page.getByRole("navigation", { name: "Open contracts" })
  const editor = page.getByTestId("canvas").locator(".tiptap")

  async function agreement(project, title) {
    const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, project))
    assert(await createContract(pool, scope, title))
    const draft = readDraft(null)
    draft.clauses.payment.content[0].content = [{ type: "text", text: "The work is payable in two instalments. ".repeat(80) }]
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
    const href = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
    return { scope, href, tab: tabs.getByRole("link", { name: title, exact: true }) }
  }
  const first = await agreement("Mercury", "Supply terms")
  const second = await agreement("Neptune", "Support terms")
  const viewKey = target => "crossclause:tabs:" + actorId + ":" + organisationId + ":view:" + new URL(target.href).pathname
  async function switchTo(target) {
    await target.tab.click()
    await page.waitForURL(target.href)
    await editor.waitFor()
  }
  async function placeCaret(clause, offset) {
    const paragraph = editor.locator(`[data-clause="${clause}"] .clause-body p`).first()
    await paragraph.click()
    await paragraph.evaluate((node, offset) => {
      const editor = node.closest(".tiptap").editor
      editor.commands.setTextSelection(editor.view.posAtDOM(node, 0) + offset)
    }, offset)
    await page.waitForFunction(({ key, clause }) => localStorage.getItem(key) === clause,
      { key: "crossclause:tab-position:" + actorId + ":" + new URL(page.url()).pathname, clause })
  }
  async function expectCaret(clause, offset) {
    await page.waitForFunction(({ clause, offset }) => {
      const selection = document.querySelector(".tiptap")?.editor?.state.selection
      return selection?.empty && selection.$head.node(1)?.attrs.id === clause && selection.$head.parentOffset === offset
    }, { clause, offset })
    assert.equal(await editor.evaluate(node => node.contains(document.activeElement)), false)
  }
  const selectedPanel = name => page.locator(".inspector").getByRole("tab", { name: new RegExp("^" + name + "(,|$)"), selected: true })

  await page.goto(first.href)
  await editor.waitFor()
  await page.waitForFunction(key => localStorage.getItem(key), contractTabStorageKey(actorId, organisationId))
  await page.goto(second.href)
  await switchTo(first)
  await placeCaret("services", 17)
  await openPanelTab(page, "Questions")
  await switchTo(second)
  const saved = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), viewKey(first))
  assert.deepEqual(Object.keys(saved).sort(), ["caret", "clause", "collapsed", "inspector", "panel", "reading", "revision"])
  assert.equal(saved.panel, "questions")
  assert.equal(saved.clause, "services")
  assert.equal(saved.revision, 2)
  await placeCaret("payment", 2800)
  await openPanelTab(page, "Checks")

  await first.tab.waitFor()
  await page.keyboard.press("Control+k")
  await page.getByRole("dialog").getByRole("searchbox").fill("tab mercury")
  await page.keyboard.press("Enter")
  await page.waitForURL(first.href)
  await selectedPanel("Questions").waitFor()
  await expectCaret("services", 17)
  await switchTo(second)
  await selectedPanel("Checks").waitFor()
  await expectCaret("payment", 2800)

  const outline = page.getByRole("button", { name: "Toggle outline", exact: true })
  const inspector = page.getByRole("button", { name: "Toggle inspector", exact: true })
  await outline.click()
  await inspector.click()
  await switchTo(first)
  await selectedPanel("Questions").waitFor()
  assert.equal(await outline.getAttribute("aria-expanded"), "true")
  await switchTo(second)
  await page.locator('.work-area[data-inspector="false"][data-outline-collapsed="true"]').waitFor()
  await expectCaret("payment", 2800)
  assert(await editor.evaluate(node => {
    const editor = node.editor
    const cursor = editor.view.coordsAtPos(editor.state.selection.head)
    const bounds = node.closest('[data-testid="canvas"]').getBoundingClientRect()
    return cursor.top >= bounds.top && cursor.bottom <= bounds.bottom
  }))
  await inspector.click()
  await selectedPanel("Checks").waitFor()

  await chooseDocumentView(page, "Read")
  await switchTo(first)
  await viewButton(page, "Write").waitFor()
  await selectedPanel("Questions").waitFor()
  await expectCaret("services", 17)
  await switchTo(second)
  await viewButton(page, "Read").waitFor()
  assert.equal((await readContract(pool, first.scope)).revision, 2)
  assert.equal((await readContract(pool, second.scope)).revision, 2)

  // The old offset is still in bounds, but belongs to different wording.
  const revised = (await readContract(pool, first.scope)).draft
  revised.clauses.services.content[0].content = [{ type: "text", text: "The new services are listed in the attached schedule." }]
  assert.equal((await saveContract(pool, first.scope, { requestId: randomUUID(), base: 2, draft: revised })).status, "saved")
  await switchTo(first)
  await expectCaret("services", 0)
  await selectedPanel("Questions").waitFor()
  await placeCaret("services", 8)
  await switchTo(second)
  await page.goto(first.href + "?clause=confidentiality")
  await expectCaret("confidentiality", 0)
  await selectedPanel("Clause").waitFor()
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), viewKey(first)), null)

  // Closing another tab clears its view. Corrupt session state cannot block a later switch.
  await switchTo(second)
  await page.evaluate(key => sessionStorage.setItem(key, "{"), viewKey(first))
  await switchTo(first)
  await expectCaret("confidentiality", 0)
  await selectedPanel("Clause").waitFor()
  assert(await page.evaluate(key => sessionStorage.getItem(key), viewKey(second)))
  await tabs.getByRole("button", { name: "Close Support terms", exact: true }).click()
  await second.tab.waitFor({ state: "detached" })
  assert.equal(await page.evaluate(key => sessionStorage.getItem(key), viewKey(second)), null)
  assert.equal((await readContract(pool, first.scope)).revision, 3)
  assert.equal((await readContract(pool, second.scope)).revision, 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
