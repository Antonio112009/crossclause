// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const desktop = { width: 1440, height: 720 }
const tablet = { width: 820, height: 850 }
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: desktop, hasTouch: true })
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

  const source = button(canvas.locator('[data-clause="payment"]'), "Clause 3")
  await source.focus()
  const original = await position()
  await source.press("Enter")
  await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).waitFor()
  await button(panel, "Business Day").click()
  await panel.getByRole("heading", { name: "Business Day", exact: true }).waitFor()
  await answer.waitFor({ state: "hidden" })

  await page.setViewportSize(tablet)
  await panel.getByRole("heading", { name: "Business Day", exact: true }).waitFor()
  assert.equal(await panel.evaluate(element => getComputedStyle(element).position), "absolute")
  const bounds = await panel.boundingBox()
  assert(bounds.x >= 0 && bounds.x + bounds.width <= tablet.width,
    `Inspector runs from ${bounds.x} to ${bounds.x + bounds.width} in a ${tablet.width}px viewport`)
  await button(panel, "Back").tap()
  await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).waitFor()
  await page.setViewportSize(desktop)
  await button(panel, "Close inspector").click()
  await panel.getByRole("heading", { name: "Fees and payment", exact: true }).waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-reference") === "acceptance")
  assert.deepEqual(await position(), original)
  assert.equal(await answer.inputValue(), unsaved)
  await panel.evaluate((element, top) => {
    if (Math.abs(element.scrollTop - top) > 1) throw Error(`Expected tools to restore scroll ${top}, got ${element.scrollTop}`)
  }, toolScroll)
  assert.equal(await canvas.getByText(unsaved, { exact: true }).count(), 0)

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
  await panel.getByText("Drafting questions", { exact: true }).waitFor()
  assert.equal(await panel.getByRole("heading", { name: "Delivery and acceptance", exact: true }).count(), 0)
  assert(!await page.locator("body").textContent().then(body => body.includes(unsaved)))
  assert.equal((await page.request.get(contract + "?clause=payment")).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
