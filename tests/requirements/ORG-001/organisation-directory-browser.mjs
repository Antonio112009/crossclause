// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const directory = origin + "/workspace"
const projectName = "Annual supply"
const firstName = "Browser Fixture Studio"
const secondName = "Independent synthetic company"
const browser = await chromium.launch()

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  const heading = (page, name) => page.getByRole("heading", { name, exact: true, level: 1 })
  const button = (page, name) => page.getByRole("button", { name, exact: true })
  const company = (page, name) => page.locator(".home-organisations .organisation-link").filter({ hasText: name })

  async function createProjectAndDraft(title, wording) {
    await owner.getByLabel("Project name", { exact: true }).fill(projectName)
    await button(owner, "Create project").click()
    await heading(owner, projectName).waitFor()
    const project = owner.url()
    await owner.getByLabel("Contract title", { exact: true }).fill(title)
    await button(owner, "Create blank draft").click()
    await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
    const contract = owner.url()
    const paragraph = owner.getByTestId("canvas").locator(".tiptap p").first()
    await paragraph.click()
    await owner.keyboard.insertText(wording)
    await paragraph.getByText(wording, { exact: true }).waitFor()
    await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
    return { project, contract }
  }

  await owner.goto(directory)
  assert.equal(new URL(owner.url()).pathname, "/sign-in")
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await company(owner, firstName).click()
  await heading(owner, firstName).waitFor()
  const firstOrganisation = owner.url()
  const firstTitle = "Synthetic first company contract"
  const firstWording = "The first company keeps its proof of payment."
  const first = await createProjectAndDraft(firstTitle, firstWording)

  await owner.goto(directory)
  await button(owner, "New organisation").click()
  await owner.getByLabel("Organisation name", { exact: true }).fill(secondName)
  await button(owner, "Create organisation").click()
  await heading(owner, secondName).waitFor()
  const secondOrganisation = owner.url()
  assert.notEqual(firstOrganisation, secondOrganisation)
  await owner.locator(".organisation-facts").getByText(/^owner$/i).waitFor()
  assert(await owner.getByRole("checkbox", { name: "Keep this organisation isolated", exact: true }).isChecked())
  const secondTitle = "Synthetic second company contract"
  const second = await createProjectAndDraft(secondTitle, "The second company keeps its delivery record.")
  assert.notEqual(first.project, second.project)
  assert.equal(await owner.getByRole("link", { name: firstTitle, exact: true }).count(), 0)

  await owner.goto(directory)
  await company(owner, secondName).waitFor()
  await company(owner, firstName).click()
  const firstProject = owner.getByRole("link", { name: projectName, exact: true })
  assert.equal(new URL(await firstProject.getAttribute("href"), origin).href, first.project)
  await firstProject.click()
  await owner.waitForURL(first.project)
  await owner.getByRole("link", { name: firstTitle, exact: true }).click()
  await owner.getByTestId("canvas").getByText(firstWording, { exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: secondTitle, exact: true }).count(), 0)

  const role = "Synthetic supplying party"
  await owner.goto(first.contract + "/settings")
  await owner.getByLabel("Our party’s role", { exact: true }).fill(role)
  await button(owner, "Save drafting brief").click()
  await owner.waitForURL(first.contract)
  await owner.getByTestId("canvas").getByText(`· Our role · ${role}`, { exact: true }).waitFor()
  await button(owner.getByRole("banner"), "Switch organisation").getByText(firstName, { exact: true }).waitFor()
  await owner.getByRole("banner").getByText(projectName, { exact: true }).waitFor()

  await owner.goto(firstOrganisation + "/search")
  const query = owner.getByRole("searchbox", { name: "Words or quoted phrase", exact: true })
  await query.fill('"proof of payment"')
  await button(owner, "Search").click()
  const sourceResults = owner.getByRole("region", { name: "Clauses", exact: true })
  const previousSelection = sourceResults.getByRole("checkbox", { name: /Compare/ })
  await previousSelection.check()
  assert(await previousSelection.isChecked())
  await owner.goto(first.contract)

  await button(owner, "Switch organisation").click()
  const switcher = owner.getByRole("dialog", { name: "Switch organisation", exact: true })
  await button(switcher, secondName).click()
  await owner.waitForURL(secondOrganisation)
  await heading(owner, secondName).waitFor()
  assert.equal(await owner.getByText(firstTitle, { exact: true }).count(), 0)
  assert.equal(await owner.getByRole("navigation", { name: "Open contracts", exact: true }).count(), 0)
  await owner.getByRole("link", { name: "Search organisation", exact: true }).click()
  await query.waitFor()
  assert.equal(await query.inputValue(), "")
  assert.equal(await previousSelection.count(), 0)
  await query.fill('"proof of payment"')
  await button(owner, "Search").click()
  await owner.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  await owner.goto(second.contract)
  const openContracts = owner.getByRole("navigation", { name: "Open contracts", exact: true })
  await openContracts.getByRole("link", { name: secondTitle, exact: true }).waitFor()
  assert.equal(await openContracts.getByRole("listitem").count(), 1)
  assert.equal(await owner.getByText(firstTitle, { exact: true }).count(), 0)
  assert.equal(await owner.getByText(role, { exact: false }).count(), 0)

  await owner.goto(first.project + "/people")
  const colleague = { email: "reader@example.test", name: "Synthetic directory reader", role: "reader", password }
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  await company(reader, firstName).waitFor()
  assert.equal(await company(reader, secondName).count(), 0)
  assert.equal((await reader.request.get(secondOrganisation)).status(), 404)
  assert.equal((await reader.request.get(second.contract)).status(), 404)
  await reader.goto(first.contract)
  await button(reader, "Switch organisation").click()
  const restrictedSwitcher = reader.getByRole("dialog", { name: "Switch organisation", exact: true })
  await restrictedSwitcher.getByText("No other organisations available.", { exact: true }).waitFor()
  assert.equal(await button(restrictedSwitcher, secondName).count(), 0)
} finally {
  await browser.close()
}
