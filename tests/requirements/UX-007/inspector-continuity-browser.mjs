// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab, panelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const desktop = { width: 1440, height: 720 }
const tablet = { width: 820, height: 850 }
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  page.setDefaultTimeout(7500)
  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  const projectName = "SyntheticReferenceProjectWithAnUnbrokenName".repeat(2)
  await page.getByLabel("Project name", { exact: true }).fill(projectName)
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: projectName, exact: true }).waitFor()
  await page.getByRole("link", { name: "Browse starter templates", exact: true }).click()
  await page.getByRole("link", { name: "Statement of Work (SOW)", exact: true }).click()
  const template = page.getByRole("region", { name: "Statement of Work (SOW)", exact: true })
  await template.getByLabel("Contract title", { exact: true }).fill("Synthetic agreement with references")
  await button(template, "Create from this template").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: readDraft(null) })).status, "saved")
  const otherScope = { actorId: scope.actorId, organisationId: randomUUID(), projectId: randomUUID(), contractId: randomUUID() }
  const otherName = "SecondSyntheticOrganisationNameWithNoSpaces".repeat(2)
  const otherProject = "Independent consultancy project"
  const otherTitle = "Independent consultancy agreement"
  assert(await createOrganisation(pool, otherScope, otherName))
  assert(await createProject(pool, otherScope, otherScope.projectId, otherProject))
  assert(await createContract(pool, otherScope, otherTitle))
  await page.goto(contract + "?clause=payment")

  const canvas = page.getByTestId("canvas")
  const position = () => canvas.evaluate(element => {
    const { from, to } = element.querySelector(".tiptap").editor.state.selection
    return { from, to }
  })
  const panel = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  await panel.getByRole("heading", { name: "Fees and payment", exact: true }).waitFor()
  await panel.getByText("Current clause 4", { exact: true }).waitFor()
  // The first outgoing and the first dependent clause show without scrolling the panel.
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  await button(outline, "Add clause").waitFor()
  await outline.getByRole("button", { name: /Delivery and acceptance$/ }).click()
  await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).waitFor()
  await panel.getByText("Current clause 3", { exact: true }).waitFor()
  assert(await panel.evaluate(element => element.scrollWidth <= element.clientWidth))
  assert.equal(await panel.evaluate(element => element.scrollTop), 0)
  for (const card of ["[data-target]", "[data-impact-target]"]) {
    const shown = await panel.locator(card).first().boundingBox()
    const pane = await panel.boundingBox()
    assert(shown && shown.y >= pane.y && shown.y + shown.height <= pane.y + pane.height, `${card} must show at 1440 × 900`)
  }

  // Many outgoing links leave the dependent clauses in view and open in full on request. A broken link always shows.
  const { draft: linked, revision } = await readContract(pool, scope)
  const unlinked = structuredClone(linked)
  const targets = ["services", "payment", "termination", "confidentiality"]
  linked.order = linked.order.filter(clause => clause !== "confidentiality")
  delete linked.clauses.confidentiality
  linked.clauses.acceptance.content.push({ type: "paragraph", content: targets.map(target => ({ type: "reference", attrs: { target } })) })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: revision, draft: linked })).status, "saved")
  const showAll = button(panel, "Show all (5)")
  await showAll.waitFor()
  const shownTargets = () => panel.locator(".reference-card[data-target]").evaluateAll(cards => cards.map(card => card.dataset.target))
  assert.deepEqual((await shownTargets()).slice(1), ["services", "payment", "confidentiality"])
  const dependent = await panel.locator("[data-impact-target]").first().boundingBox()
  const visible = await panel.boundingBox()
  assert(dependent.y + dependent.height <= visible.y + visible.height, `The dependent clause ends at ${dependent.y + dependent.height} px, below the panel`)
  await showAll.click()
  assert.deepEqual((await shownTargets()).slice(1), targets)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: revision + 1, draft: unlinked })).status, "saved")
  await showAll.waitFor({ state: "hidden" })
  await outline.getByRole("button", { name: /Fees and payment$/ }).click()

  await page.setViewportSize(desktop)

  // The arrow keys, Home and End move between the tabs and choose them.
  const chosen = async name => {
    const tab = panelTab(page, name)
    assert.equal(await tab.getAttribute("aria-selected"), "true")
    assert(await tab.evaluate(element => element === document.activeElement))
    assert.equal(await panel.getByRole("tabpanel").count(), 1)
    assert.equal(await panel.getByRole("tab").and(page.locator('[tabindex="0"]')).count(), 1)
  }
  await panelTab(page, "Clause").focus()
  for (const [key, name] of [["ArrowRight", "Questions"], ["End", "Checks"], ["ArrowRight", "Clause"], ["ArrowLeft", "Checks"],
    ["Home", "Clause"], ["ArrowRight", "Questions"]]) {
    await page.keyboard.press(key)
    await chosen(name)
  }
  assert.equal(await panelTab(page, "Questions").getAttribute("aria-label"), "Questions, 3 open questions")
  await panel.getByLabel("Guidance level", { exact: true }).selectOption("Thorough")
  const question = panel.locator(".drafting-questions > .drafting-question").first()
  await question.getByText("Record a decision", { exact: true }).click()
  const answer = question.getByLabel("Answer or reason", { exact: true })
  const unsaved = "Confirm the delivery receipt at the next synthetic meeting."
  await answer.fill(unsaved)
  const toolScroll = await panel.evaluate(element => {
    element.scrollTop = Math.min(120, element.scrollHeight - element.clientHeight)
    return element.scrollTop
  })
  assert(toolScroll > 0, "The drafting tools must overflow to prove scroll restoration")

  await openPanelTab(page, "Checks")
  assert.equal(await panel.evaluate(element => element.scrollTop), 0)
  await openPanelTab(page, "Questions")
  assert.equal(await answer.inputValue(), unsaved)
  assert.equal(await panel.evaluate(element => element.scrollTop), toolScroll)

  const source = button(canvas.locator('[data-clause="payment"]'), "Clause 3")
  await source.focus()
  const original = await position()
  await source.press("Enter")
  await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).waitFor()
  await button(panel, "Business Day").click()
  await panel.getByRole("heading", { name: "Business Day", exact: true }).waitFor()
  await answer.waitFor({ state: "hidden" })
  assert.equal(await panelTab(page, "Clause").getAttribute("aria-selected"), "true")

  await page.setViewportSize(tablet)
  await panel.getByRole("heading", { name: "Business Day", exact: true }).waitFor()
  assert.equal(await panel.evaluate(element => getComputedStyle(element).position), "absolute")
  const bounds = await panel.boundingBox()
  assert(bounds.x >= 0 && bounds.x + bounds.width <= tablet.width,
    `Inspector runs from ${bounds.x} to ${bounds.x + bounds.width} in a ${tablet.width}px viewport`)
  await button(panel, "Back").tap()
  await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).waitFor()
  await page.setViewportSize(desktop)
  await button(panel, "Back").click()
  await answer.waitFor()
  assert.equal(await panelTab(page, "Questions").getAttribute("aria-selected"), "true")
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-reference") === "acceptance")
  assert.deepEqual(await position(), original)
  assert.equal(await answer.inputValue(), unsaved)
  await panel.evaluate((element, top) => {
    if (Math.abs(element.scrollTop - top) > 1) throw Error(`Expected tools to restore scroll ${top}, got ${element.scrollTop}`)
  }, toolScroll)
  assert.equal(await canvas.getByText(unsaved, { exact: true }).count(), 0)

  // Moving to another clause keeps the question that holds the unfinished answer.
  await outline.getByRole("button", { name: /Scope of services$/ }).click()
  assert.equal(await answer.inputValue(), unsaved)
  await outline.getByRole("button", { name: /Fees and payment$/ }).click()

  await button(page, "Switch organisation").click()
  const switcher = page.getByRole("dialog", { name: "Switch organisation", exact: true })
  await button(switcher, otherName).click()
  await page.waitForURL(origin + "/workspace/" + otherScope.organisationId)
  const projectPath = `/workspace/${otherScope.organisationId}/projects/${otherScope.projectId}`
  const draftPath = `${projectPath}/contracts/${otherScope.contractId}`
  await page.getByRole("link", { name: otherProject, exact: true }).click()
  await page.waitForURL(origin + projectPath)
  const workingDraft = page.getByRole("link", { name: new RegExp(otherTitle) }).and(page.locator(`[href="${draftPath}"]`))
  await workingDraft.click()
  await page.waitForURL(origin + draftPath)
  await canvas.getByRole("heading", { name: otherTitle, exact: true }).waitFor()
  const secondTools = page.locator(".inspector .drafting-questions")
  const blankAnswers = secondTools.locator('textarea[name="body"]')
  await blankAnswers.first().waitFor({ state: "attached" })
  assert((await blankAnswers.evaluateAll(fields => fields.map(field => field.value))).every(value => value === ""))
  if (!await panel.isVisible()) await button(page, "Toggle inspector").click()
  assert.equal(await panelTab(page, "Clause").getAttribute("aria-selected"), "true")
  await openPanelTab(page, "Questions")
  await panel.getByText("Drafting questions", { exact: true }).waitFor()
  assert.equal(await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).count(), 0)
  assert(!await page.locator("body").textContent().then(body => body.includes(unsaved)))
  assert.equal((await page.request.get(contract + "?clause=payment")).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
