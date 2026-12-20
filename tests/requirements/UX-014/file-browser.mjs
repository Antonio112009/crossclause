// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractDraftingBrief, createContract } from "../../../src/server/contracts.ts"
import { listContractSnapshots } from "../../../src/server/contract-snapshots.ts"
import { createProject } from "../../../src/server/projects.ts"
import { createProjectFolder, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { chooseDocumentView } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const file = page => page.getByRole("button", { name: "File", exact: true })
const item = (page, name) => page.getByRole("menuitem", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const reader = await browser.newPage({ viewport: { width: 1024, height: 768 } })
  for (const page of [owner, reader]) page.setDefaultTimeout(9000)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  assert(await createProject(pool, scope, scope.projectId, "File menu project"))
  assert(await createContract(pool, scope, "Editor contract details"))
  const brief = { transactionType: "Private consultancy", otherParty: "Private customer", documentLanguage: "Welsh" }
  assert.equal((await changeContractDraftingBrief(pool, scope, { requestId: randomUUID(), base: 1, brief })).status, "saved")
  const parent = await createProjectFolder(pool, scope, randomUUID(), null, "Commercial")
  const child = await createProjectFolder(pool, scope, randomUUID(), parent.id, "North")
  assert.equal(await moveContractToFolder(pool, scope, { contractId: scope.contractId, folderId: child.id, version: 1 }), "saved")
  assert(await setContractTag(pool, scope, "Retainer", true))

  await owner.goto(contract)
  await owner.getByText("1 clause", { exact: true }).waitFor()
  const status = page => page.locator(".contract-status")
  const fullEditor = owner.locator(".workspace")
  const editorToolbar = fullEditor.locator(":scope > .editor-bar")
  const body = owner.getByTestId("canvas")
  await status(owner).getByText("3 open questions", { exact: true }).waitFor()
  assert.equal(await status(owner).getByRole("link").getAttribute("href"), new URL(contract).pathname + "/versions")
  await status(owner).locator('[title="Clause 1 · Introduction"]').waitFor()
  const rows = await fullEditor.locator(":scope > .topbar, :scope > .contract-tabs, :scope > .editor-bar").count()
  assert.equal(rows, 3)
  await owner.setViewportSize({ width: 760, height: 768 })
  const breadcrumbs = owner.locator(".topbar .breadcrumbs")
  const navigation = owner.locator(".topbar .header-end")
  const breadcrumbBounds = await breadcrumbs.boundingBox()
  const organisationBounds = await breadcrumbs.getByRole("button").boundingBox()
  const navigationBounds = await navigation.boundingBox()
  assert(breadcrumbBounds && organisationBounds && navigationBounds)
  assert(organisationBounds.x + organisationBounds.width <= navigationBounds.x)
  assert(breadcrumbBounds.x + breadcrumbBounds.width <= navigationBounds.x)
  await owner.setViewportSize({ width: 900, height: 768 })
  assert.equal(await status(owner).getByText(/open questions?/).isVisible(), false)
  const view = owner.getByRole("button", { name: "View · Write", exact: true })
  await view.click()
  await owner.getByRole("menuitem", { name: "Revision 2", exact: true }).waitFor()
  const menu = owner.getByRole("menu")
  await menu.getByText("3 open questions", { exact: true }).waitFor()
  await menu.getByRole("menuitemcheckbox", { name: "Show outline" }).click()
  const outlineOverlay = owner.getByRole("navigation", { name: "Document outline" })
  await outlineOverlay.waitFor({ state: "hidden" })
  await view.click()
  await owner.getByRole("menuitemcheckbox", { name: "Show outline" }).click()
  await outlineOverlay.waitFor()
  await view.click()
  await owner.getByRole("menuitemcheckbox", { name: "Show inspector" }).click()
  await owner.getByRole("complementary", { name: "Reference inspector" }).waitFor()
  await owner.getByRole("button", { name: "Close inspector" }).click()
  for (const { width, height } of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
    await owner.setViewportSize({ width, height })
    const toolbarBounds = await editorToolbar.boundingBox()
    const canvasBounds = await body.boundingBox()
    const statusBounds = await status(owner).boundingBox()
    assert(toolbarBounds && canvasBounds && statusBounds)
    assert(toolbarBounds.height < 60 && toolbarBounds.y + toolbarBounds.height <= canvasBounds.y)
    assert(statusBounds.y >= canvasBounds.y + canvasBounds.height - 1 && statusBounds.y + statusBounds.height <= height)
    const outline = owner.getByRole("navigation", { name: "Document outline" })
    const bounds = await outline.boundingBox()
    const buttons = outline.locator(".outline-move").getByRole("button")
    assert.equal(await buttons.count(), 5)
    for (const button of await buttons.all()) {
      const box = await button.boundingBox()
      assert(box && box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= height)
    }
  }
  await body.locator(".clause-body p").first().click()
  const sheet = body.locator(".tiptap")
  const caret = await sheet.evaluate(element => {
    const { anchor, head } = element.editor.state.selection
    return { anchor, head }
  })
  assert.equal(caret.anchor, caret.head)
  const confirmedTime = await status(owner).locator("time.saved-at").getAttribute("datetime")
  assert(confirmedTime)
  await owner.route("**/events?*", route => route.abort("connectionreset"))
  await chooseDocumentView(owner, "Read")
  await status(owner).getByRole("status").filter({ hasText: /^Reconnecting…/ }).waitFor()
  assert.equal(await status(owner).locator("time.saved-at").getAttribute("datetime"), confirmedTime)
  assert.equal(await editorToolbar.getByText("Reconnecting…", { exact: true }).count(), 0)
  await owner.unroute("**/events?*")
  await chooseDocumentView(owner, "Structure")
  await chooseDocumentView(owner, "Write")
  await owner.waitForFunction(({ anchor, head }) => {
    const sheet = document.querySelector(".editor-document .tiptap")
    const selection = sheet?.editor?.state.selection
    return document.activeElement === sheet && selection?.anchor === anchor && selection.head === head
  }, caret)
  await status(owner).getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await file(owner).press("Enter")
  await item(owner, "Save version").waitFor()
  assert.equal(await item(owner, "Save").count(), 0)
  await item(owner, "Contract details").click()
  const details = page => page.getByRole("region", { name: "Contract details" })
  for (const value of [...Object.values(brief), "Project root / Commercial / North", "Retainer", "Draft"]) {
    await details(owner).getByText(value, { exact: true }).waitFor()
  }
  assert.equal(await details(owner).getByRole("link").count(), 3)
  await owner.getByRole("link", { name: "Back to draft" }).click()
  await file(owner).click()
  await item(owner, "Client preview").click()
  await owner.getByRole("dialog").waitFor()
  await owner.keyboard.press("Escape")
  await file(owner).click()
  const download = owner.waitForEvent("download")
  await item(owner, "Download Word document").click()
  assert.match((await download).suggestedFilename(), /\.docx$/)
  await file(owner).click()
  await item(owner, "Save version").click()
  await owner.getByLabel("Snapshot name for revision 2").fill("Initial terms")
  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 2, brief: { ...brief, otherParty: "Different private customer" },
  })).status, "saved")
  await owner.getByRole("button", { name: "Save snapshot" }).click()
  await owner.getByRole("link", { name: /Open snapshot Initial terms/ }).waitFor()
  assert.equal((await listContractSnapshots(pool, scope))[0].revision, 2)
  const revisions = owner.getByRole("region", { name: "Version history", exact: true })
  assert.equal(await revisions.getByRole("link", { name: "Open revision 2", exact: true }).count(), 0)
  await revisions.getByText("Saved revisions", { exact: true }).click()
  for (const number of [1, 2, 3]) {
    const row = revisions.getByRole("listitem").filter({ has: owner.getByRole("link", { name: "Open revision " + number, exact: true }) })
    await row.getByText(/Browser Owner/).waitFor()
    assert(await row.locator("time").getAttribute("datetime"))
  }
  await owner.goto(contract + "?revision=2")
  await file(owner).click()
  await item(owner, "Current contract details").waitFor()
  assert.equal(await item(owner, "Save version").count(), 0)

  await owner.goto(contract)
  await owner.route(contract, route => route.request().headers()["next-action"] ? route.abort("connectionreset") : route.continue())
  await owner.getByTestId("canvas").locator(".clause-body p").first().click()
  await owner.keyboard.insertText("Pending wording.")
  await status(owner).getByRole("status").filter({ hasText: /^Could not save/ }).waitFor()
  assert(await status(owner).locator("time.saved-at").getAttribute("datetime"))
  assert(await owner.locator(".tiptap").evaluate(element => document.activeElement === element))
  await file(owner).click()
  assert.equal(await item(owner, "Save version").getAttribute("aria-disabled"), "true")
  await owner.keyboard.press("Escape")
  await owner.unroute(contract)
  await owner.getByRole("button", { name: "Retry", exact: true }).click()
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await file(owner).click()
  assert.match(await item(owner, "Save version").getAttribute("href"), /nameRevision=4#item-name$/)
  await owner.keyboard.press("Escape")
  const deepPrompt = "What should happen if the agreement and a schedule give different instructions?"
  const deepCard = owner.locator(".drafting-question").filter({ hasText: deepPrompt })
  await owner.getByLabel("Guidance level").selectOption("Deep Review")
  await deepCard.getByText("Record a decision", { exact: true }).click()
  await deepCard.getByLabel("Answer or reason").fill("Discuss priority with the project team.")
  await deepCard.getByRole("button", { name: "Defer", exact: true }).click()
  const history = owner.getByText("Saved decisions (1)", { exact: true })
  await history.waitFor()
  await status(owner).getByText("3 open questions", { exact: true }).waitFor()
  await history.click()
  await deepCard.getByText("Update decision", { exact: true }).click()
  await deepCard.getByLabel("Answer or reason").fill("Review priority before the next draft.")
  await deepCard.getByRole("button", { name: "Reopen question", exact: true }).click()
  await status(owner).getByText("4 open questions", { exact: true }).waitFor()
  await owner.getByLabel("Guidance level").selectOption("Balanced")
  await status(owner).getByText("4 open questions", { exact: true }).waitFor()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "File reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  assert.equal(await status(reader).getByText(/open questions?/).count(), 0)
  await file(reader).click()
  for (const name of ["Save version", "Download Word document", "Client preview"]) assert.equal(await item(reader, name).count(), 0)
  await item(reader, "Contract details").click()
  await details(reader).getByText("Retainer").waitFor()
  assert.equal(await details(reader).getByRole("link").count(), 0)
  assert.doesNotMatch(await reader.content(), /Private consultancy|private customer|Welsh|Review status/i)
  const response = await reader.goto(project + "/contracts/" + randomUUID() + "/details")
  assert.equal(response.status(), 404)
  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language" }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(contract)
  await owner.getByText("1 пункт", { exact: true }).waitFor()
  assert((await editorToolbar.boundingBox()).height < 60)
  await owner.getByRole("button", { name: "Файл", exact: true }).click()
  await item(owner, "Сведения о договоре").click()
  await owner.getByRole("heading", { name: "Сведения о договоре" }).waitFor()
  await owner.getByText("Welsh", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
