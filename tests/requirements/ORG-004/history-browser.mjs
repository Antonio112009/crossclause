// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { contractComparisonHref } from "../../../src/lib/contract-tabs.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const secret = /Zephyrine/
const visibleText = page => page.locator("body").evaluate(body => {
  const copy = body.cloneNode(true)
  copy.querySelectorAll("script, [hidden]").forEach(element => element.remove())
  return copy.textContent
})

try {
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const colleague = await context.newPage()
  for (const page of [owner, colleague]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Zephyrine project"))
  const [first, second] = [randomUUID(), randomUUID()].map(contractId => ({ ...scope, contractId }))
  for (const contract of [first, second]) {
    assert(await createContract(pool, contract, "Zephyrine agreement " + contract.contractId.slice(0, 4)))
    assert.equal((await saveContract(pool, contract, { requestId: randomUUID(), base: 1, draft: readDraft(null) })).status, "saved")
  }
  const project = `${organisation}/projects/${scope.projectId}`
  const contract = `${project}/contracts/${first.contractId}`
  const path = item => `${new URL(project).pathname}/contracts/${item.contractId}`

  await owner.goto(project + "/people")
  const invitee = { name: "Synthetic Editor", email: "history@example.test", role: "editor", password }
  await registerColleague(owner, colleague, invitee)
  await enrolFirstSession(colleague, { origin, ...invitee })

  const clause = "?clause=" + readDraft(null).order[0]
  const addresses = [organisation, organisation + "/notifications", origin + contractComparisonHref(scope.organisationId, path(first), path(second)),
    `${organisation}/search?project=${scope.projectId}`,
    ...["", "/folders", "/map", "/clients", "/templates"].map(section => project + section),
    ...["/versions", "/notes", "/decisions", "/details", "/rationale" + clause, "/proposals" + clause].map(section => contract + section)]
  const tabs = []
  for (const address of addresses) {
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    const response = await page.goto(address)
    assert.equal(response.status(), 200, address)
    assert.match(await visibleText(page), secret, address)
    const opened = page.url()
    // Move on within the application, so its router keeps the page that is left.
    const documents = []
    page.on("request", request => { if (request.isNavigationRequest()) documents.push(request.url()) })
    await page.getByRole("link", { name: address.endsWith("/notifications") ? "Organisations" : "Notifications", exact: true }).first().click()
    await page.waitForURL(address.endsWith("/notifications") ? origin + "/workspace" : organisation + "/notifications")
    assert.deepEqual(documents, [], address)
    // Comparison pins each revision in its address.
    tabs.push({ page, address: opened })
  }

  // On a slow device, Back can follow a link before the page that it opened has settled.
  const slow = await context.newPage()
  slow.setDefaultTimeout(7500)
  await slow.goto(project)
  await (await context.newCDPSession(slow)).send("Emulation.setCPUThrottlingRate", { rate: 8 })
  await slow.getByRole("link", { name: "Notifications", exact: true }).first().click()
  await slow.waitForURL(organisation + "/notifications")
  const reopened = slow.waitForResponse(response => response.url() === project && response.request().isNavigationRequest())
  await Promise.all([reopened, slow.goBack()])
  await slow.close()

  // Forward leads to a contract that was open before Back.
  const ahead = await context.newPage()
  ahead.setDefaultTimeout(7500)
  await ahead.goto(project)
  await ahead.getByRole("link", { name: /Zephyrine agreement/ }).first().click()
  await ahead.waitForURL(/\/contracts\/[a-f0-9-]+/)
  await ahead.getByRole("textbox", { name: "Agreement text", exact: true }).waitFor()
  await ahead.goBack()
  await ahead.waitForURL(project)
  await ahead.getByRole("link", { name: /Zephyrine agreement/ }).first().waitFor()

  const person = (await listProjectAccess(pool, scope)).find(item => item.email === invitee.email)
  assert(await revokeProjectAccess(pool, scope, person.id, person.grantVersion))
  const shown = []
  for (const { page, address } of tabs) {
    const checked = page.waitForResponse(response => response.url() === address && response.request().isNavigationRequest(), { timeout: 3000 }).catch(() => null)
    await page.goBack()
    const response = await checked
    await page.waitForLoadState()
    if (!response || secret.test(await visibleText(page))) shown.push(address.replace(organisation, "").replaceAll(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "…"))
    await page.close()
  }
  assert.deepEqual(shown, [])
  const forward = ahead.waitForResponse(response => response.url().includes("/contracts/") && response.request().isNavigationRequest())
  await ahead.goForward()
  assert.equal((await forward).status(), 404)
  await ahead.waitForLoadState()
  assert.doesNotMatch(await visibleText(ahead), secret)

  // A move within one page keeps it open. Leaving unsaved text still asks first, and staying keeps the address.
  await owner.goto(project)
  await owner.getByRole("link", { name: /Zephyrine agreement/ }).first().click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const address = owner.url()
  const opened = { ...scope, contractId: new URL(address).pathname.split("/").at(-1) }
  const sheet = owner.getByRole("textbox", { name: "Agreement text", exact: true })
  await sheet.waitFor()
  let blocked = true
  await owner.route(url => url.href.startsWith(address), route => blocked && route.request().method() !== "GET" ? route.abort() : route.continue())
  await sheet.locator("p").first().click()
  await owner.keyboard.type("Quillon wording. ")
  const dialogs = []
  let stay = true
  owner.on("dialog", dialog => { dialogs.push(dialog.type()); return stay ? dialog.dismiss() : dialog.accept() })
  await owner.evaluate(() => { window.location.hash = "place" })
  await owner.goBack()
  await owner.waitForURL(address)
  await sheet.getByText("Quillon wording.", { exact: false }).waitFor()
  assert.deepEqual(dialogs, [])
  await owner.evaluate(() => window.history.back())
  for (let attempt = 0; attempt < 50 && !dialogs.length; attempt++) await owner.waitForTimeout(100)
  assert.deepEqual(dialogs, ["beforeunload"])
  assert.equal(owner.url(), address)
  await sheet.getByText("Quillon wording.", { exact: false }).waitFor()
  blocked = false
  for (let attempt = 0; attempt < 100 && (await readContract(pool, opened)).revision === 2; attempt++) await owner.waitForTimeout(100)
  assert.match(JSON.stringify((await readContract(pool, opened)).draft), /Quillon wording/)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
