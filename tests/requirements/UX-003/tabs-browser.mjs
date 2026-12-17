// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  const reader = await browser.newPage()
  for (const browserPage of [page, reader]) browserPage.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  const link = (root, name) => root.getByRole("link", { name, exact: true })
  const tabs = root => root.getByRole("navigation", { name: "Open contracts" })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  async function createContract(project, document) {
    await page.goto(organisation)
    await page.getByLabel("Project name").fill(project)
    await button(page, "Create project").click()
    await page.getByRole("heading", { name: project, level: 1 }).waitFor()
    const projectUrl = page.url()
    await page.getByLabel("Contract title", { exact: true }).fill(document)
    await button(page, "Create blank draft").click()
    await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
    const path = new URL(page.url()).pathname
    await page.waitForFunction(current => {
      const key = Object.keys(localStorage).find(value => value.startsWith("crossclause:tabs:"))
      return key && JSON.parse(localStorage.getItem(key)).includes(current)
    }, path)
    return { project: projectUrl, href: page.url(), path }
  }
  const mainTitle = "Synthetic principal agreement"
  const appendixTitle = "Synthetic restricted appendix"
  const main = await createContract("Principal project", mainTitle)
  const appendix = await createContract("Restricted project", appendixTitle)
  await link(tabs(page), mainTitle).waitFor()
  await page.goto(main.href + "?revision=1")
  await link(tabs(page), mainTitle + ", revision 1").waitFor()
  assert.equal(await link(tabs(page), mainTitle + ", revision 1").getAttribute("aria-current"), "page")
  await link(tabs(page), mainTitle).waitFor()
  await link(tabs(page), appendixTitle).waitFor()
  await page.reload()
  await link(tabs(page), appendixTitle).waitFor()
  const stored = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(value => value.startsWith("crossclause:tabs:"))
    return JSON.parse(localStorage.getItem(key))
  })
  assert(stored.every(path => typeof path === "string" && path.startsWith("/workspace/")))
  assert(!JSON.stringify(stored).includes(appendixTitle))

  await page.setViewportSize({ width: 820, height: 850 })
  await link(tabs(page), mainTitle).tap()
  await page.waitForURL(main.href)
  await link(tabs(page), mainTitle + ", revision 1").waitFor()
  await button(tabs(page), "Close " + mainTitle + ", revision 1").tap()
  assert.equal(await link(tabs(page), mainTitle + ", revision 1").count(), 0)
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-current") === "page")

  await page.route(main.href, route => route.request().method() === "POST" ? route.abort() : route.continue())
  const canvas = page.getByTestId("canvas")
  await canvas.locator(".tiptap .clause-body p").first().click()
  const failed = page.waitForEvent("requestfailed", { predicate: request =>
    request.method() === "POST" && request.url() === main.href })
  await page.keyboard.insertText("Synthetic edit to retain.")
  await failed
  await button(page, "Retry").waitFor()
  await link(tabs(page), appendixTitle).tap()
  await tabs(page).getByText("Save your changes before switching tabs.", { exact: true }).waitFor()
  assert.equal(page.url(), main.href)
  await canvas.getByText("Synthetic edit to retain.", { exact: true }).waitFor()
  await button(tabs(page), "Close " + mainTitle).tap()
  await tabs(page).getByText("Save your changes before closing this tab.", { exact: true }).waitFor()
  assert.equal(page.url(), main.href)
  await page.unroute(main.href)
  await button(page, "Retry").click()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await link(tabs(page), appendixTitle).tap()
  await page.waitForURL(appendix.href)
  await link(tabs(page), mainTitle).tap()
  await page.waitForURL(main.href)
  await canvas.getByText("Synthetic edit to retain.", { exact: true }).waitFor()
  await button(tabs(page), "Close " + mainTitle).tap()
  await page.waitForURL(appendix.href)
  await link(tabs(page), appendixTitle).waitFor()
  assert.equal(await link(tabs(page), mainTitle).count(), 0)

  await page.goto(main.project + "/people")
  const invitee = { email: "reader@example.test", name: "Tab Reader", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(main.href)
  await link(tabs(reader), mainTitle).waitFor()
  await reader.evaluate(paths => {
    const key = Object.keys(localStorage).find(value => value.startsWith("crossclause:tabs:"))
    localStorage.setItem(key, JSON.stringify(paths))
  }, [main.path, appendix.path, main.path + "?revision=987654"])
  await reader.reload()
  const endpoint = new URL(`/api/organisations/${organisationId}/contract-tabs`, origin)
  for (const name of [main.path, appendix.path, main.path + "?revision=987654"]) endpoint.searchParams.append("tab", name)
  const response = await reader.request.get(endpoint.href)
  assert.equal(response.status(), 200)
  assert.equal(response.headers()["cache-control"], "private, no-store")
  assert.deepEqual(await response.json(), { tabs: [{ href: main.path, title: mainTitle, revision: null }] })
  await reader.waitForFunction(({ path }) => {
    const key = Object.keys(localStorage).find(value => value.startsWith("crossclause:tabs:"))
    return localStorage.getItem(key) === JSON.stringify([path])
  }, main)
  assert.equal(await link(tabs(reader), appendixTitle).count(), 0)
  const access = await browser.newPage()
  assert.equal((await access.request.get(endpoint.href)).status(), 401)

  await page.reload()
  await button(page, "Remove access for " + invitee.name).click()
  await button(page, "Remove access for " + invitee.name).waitFor({ state: "hidden" })
  const denied = await reader.request.get(endpoint.href)
  assert([200, 404].includes(denied.status()))
  assert(!(await denied.text()).includes(mainTitle))
} finally {
  await browser.close()
}
