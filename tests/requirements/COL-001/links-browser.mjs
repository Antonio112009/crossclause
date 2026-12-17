// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const title = "Synthetic agreement for shared links"
const body = "The notice period is ten days."
const linkedHeading = "Notice address"
const replacementHeading = "Replacement notice address"
const button = (page, name) => page.getByRole("button", { name, exact: true })
const heading = (page, name) => page.getByRole("heading", { name, exact: true })
const editor = page => page.getByRole("textbox", { name: "Agreement text" })

async function createProject(page, organisation, name) {
  await page.goto(organisation)
  await page.getByLabel("Project name").fill(name)
  await button(page, "Create project").click()
  await heading(page, name).waitFor()
  return page.url()
}

async function addClause(page, name) {
  await button(page, "Add clause").click()
  await page.getByLabel("Clause title").fill(name)
  await button(page, "Add").click()
  await page.getByTestId("canvas").getByRole("heading", { name: new RegExp(name) }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
}

async function share(page, name) {
  await button(page, "Share contract").click()
  const dialog = page.getByRole("dialog", { name: "Share contract" })
  await dialog.getByRole("button", { name }).click()
  const link = await dialog.getByLabel("Share link").inputValue()
  await dialog.getByRole("status").waitFor()
  await button(dialog, "Close sharing").click()
  return link
}

async function addAccount(access, page, name, role) {
  const email = name.toLowerCase().replaceAll(" ", "-") + "@example.test"
  await registerColleague(access, page, { email, name, role, password })
  return email
}

const browser = await chromium.launch()
try {
  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  const access = await ownerContext.newPage()
  const colleague = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, access, colleague, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const project = await createProject(owner, organisation, "Shared project")
  await owner.getByLabel("Contract title").fill(title)
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const draft = owner.url()
  await owner.locator(".clause-body p").first().click()
  await owner.keyboard.insertText(body)
  await owner.getByText(body, { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await addClause(owner, linkedHeading)

  await ownerContext.grantPermissions(["clipboard-read", "clipboard-write"], { origin })
  await owner.bringToFront()
  const live = await share(owner, /^Copy live draft link$/)
  assert.equal(live, draft)
  assert.equal(await owner.evaluate(() => navigator.clipboard.readText()), live)
  const fixed = await share(owner, /^Copy fixed revision \d+ link$/)
  const number = new URL(fixed).searchParams.get("revision")
  assert.equal(number, "3")
  const clause = await share(owner, /^Copy live clause link$/)
  const clauseId = new URL(clause).searchParams.get("clause")
  assert.match(clauseId, /^clause-[a-f0-9-]+$/)
  const anonymous = await reader.request.get(clause, { maxRedirects: 0 })
  assert.equal(anonymous.status(), 307)
  const signIn = new URL(anonymous.headers().location, origin)
  const target = new URL(clause)
  assert.equal(signIn.pathname, "/sign-in")
  assert.equal(signIn.searchParams.get("next"), target.pathname + target.search)

  const unrelated = await createProject(owner, organisation, "Separate project")
  await access.goto(unrelated + "/people")
  const readerLogin = await addAccount(access, reader, "Synthetic Reader", "reader")
  await enrolFirstSession(reader, { origin, email: readerLogin, password })
  const denied = await reader.request.get(clause)
  assert.equal(denied.status(), 404)
  const deniedPage = await denied.text()
  assert(!deniedPage.includes(title) && !deniedPage.includes(body))
  assert.equal((await reader.request.head(draft + "/events")).status(), 404)

  await access.goto(project + "/people")
  const editorLogin = await addAccount(access, colleague, "Synthetic Editor", "editor")
  const recoveryCode = await enrolFirstSession(colleague, { origin, email: editorLogin, password, destination: live })
  await colleague.getByText(body, { exact: true }).waitFor()
  assert.equal(await editor(colleague).getAttribute("contenteditable"), "true")
  await reader.goto(await createInvitationLink(access, { email: readerLogin, role: "reader" }))
  await button(reader, "Accept invitation").click()
  await reader.waitForURL(project)
  await reader.goto(clause)
  await reader.getByText(body, { exact: true }).waitFor()
  assert.equal(await editor(reader).getAttribute("contenteditable"), "false")
  const outline = page => page.getByRole("navigation", { name: "Document outline" })
  assert.equal(await outline(reader).getByRole("button", { name: new RegExp(linkedHeading) }).getAttribute("aria-current"), "location")

  await colleague.goto(fixed)
  await colleague.getByText(`Revision ${number} · Read only`, { exact: true }).waitFor()
  assert.equal(await editor(colleague).getAttribute("contenteditable"), "false")
  await outline(colleague).getByRole("button", { name: new RegExp(linkedHeading) }).click()
  const fixedClause = await share(colleague, /^Copy fixed clause link$/)
  assert.equal(new URL(fixedClause).searchParams.get("revision"), number)
  assert.equal(new URL(fixedClause).searchParams.get("clause"), clauseId)

  await owner.goto(clause)
  await button(owner, "Remove selected clause").click()
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await addClause(owner, replacementHeading)
  await reader.goto(clause)
  await heading(reader, "Clause unavailable").waitFor()
  const containing = reader.getByRole("link", { name: "Open the live draft", exact: true })
  assert.equal(new URL(await containing.getAttribute("href"), origin).href, live)
  await containing.click()
  await reader.getByTestId("canvas").getByRole("heading", { name: new RegExp(replacementHeading) }).waitFor()
  assert.equal(await reader.locator(`[data-clause="${clauseId}"]`).count(), 0)
  await reader.goto(fixedClause)
  await reader.getByTestId("canvas").getByRole("heading", { name: new RegExp(linkedHeading) }).waitFor()
  assert.equal(await reader.getByTestId("canvas").getByRole("heading", { name: new RegExp(replacementHeading) }).count(), 0)

  const returningEditor = await browser.newPage()
  returningEditor.setDefaultTimeout(7500)
  await returningEditor.goto(fixedClause)
  await returningEditor.getByLabel("Email", { exact: true }).fill(editorLogin)
  await returningEditor.getByLabel("Password", { exact: true }).fill(password)
  await button(returningEditor, "Sign in").click()
  await button(returningEditor, "Use a recovery code").click()
  await returningEditor.getByLabel("Recovery code", { exact: true }).fill(recoveryCode)
  await button(returningEditor, "Verify").click()
  await returningEditor.waitForURL(fixedClause)
  await returningEditor.getByTestId("canvas").getByRole("heading", { name: new RegExp(linkedHeading) }).waitFor()
  assert.equal(await editor(returningEditor).getAttribute("contenteditable"), "false")
} finally {
  await browser.close()
}
