// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, listContractRevisions, readContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const credentials = { email: "owner@example.test", password }
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const authPool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL })

const button = (page, name) => page.getByRole("button", { name, exact: true })
const status = (page, text) => page.getByRole("status").filter({ hasText: text }).waitFor()
const paragraph = page => page.getByTestId("canvas").locator(".clause-body p").first()

async function append(page, text) {
  await paragraph(page).click()
  await page.keyboard.press("End")
  await page.keyboard.insertText(text)
}

const warns = page => page.evaluate(() => {
  const event = new Event("beforeunload", { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
})

async function endSession(context) {
  const cookie = (await context.cookies(origin)).find(item => item.name.endsWith("session_token"))
  const { rowCount } = await authPool.query(`UPDATE crossclause_auth."session" SET "expiresAt" = now() - interval '1 second'
    WHERE token = $1`, [decodeURIComponent(cookie.value).split(".")[0]])
  assert.equal(rowCount, 1)
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const editor = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  for (const view of [page, editor]) view.setDefaultTimeout(10_000)
  const recoveryCode = await enrolFirstSession(page, { origin, ...credentials })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = {
    organisationId: page.url().split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  await createProject(pool, scope, scope.projectId, "Session recovery project")
  assert(await createContract(pool, scope, "Synthetic recovery agreement"))
  const project = `${page.url()}/projects/${scope.projectId}`
  const contract = `${project}/contracts/${scope.contractId}`
  const colleague = { email: "editor@example.test", name: "Synthetic Editor", role: "editor", password }
  await page.goto(project + "/people")
  await registerColleague(page, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })

  async function savedText() {
    const { draft } = await readContract(pool, scope)
    return (draft.clauses[draft.order[0]].content[0].content ?? []).map(item => item.text).join("")
  }
  const revisions = async () => (await listContractRevisions(pool, scope)).revisions.map(item => item.revision)

  // The failed request and later typing are both saved without pressing Retry.
  await page.goto(contract)
  let blocked = true
  let held
  await page.route(contract, async route => {
    if (!route.request().headers()["next-action"]) return route.continue()
    if (blocked) return route.abort("connectionreset")
    await held?.promise
    await route.continue().catch(() => undefined)
  })

  // Hold the save so the edit is certainly unsaved when the session ends.
  async function typeAsSessionEnds(text) {
    held = Promise.withResolvers()
    const sending = page.waitForRequest(request => request.method() === "POST" && request.url() === contract)
    await append(page, text)
    await sending
    await endSession(context)
    held.resolve()
  }
  await append(page, "First edit.")
  await status(page, /^Could not save$/)
  await button(page, "Retry").waitFor()
  await append(page, " Second edit.")
  blocked = false
  await status(page, /^Saved/)
  assert.equal(await savedText(), "First edit. Second edit.")
  assert.deepEqual(await revisions(), [3, 2, 1])

  // An edit in progress when the session ends keeps the draft and its leave warning.
  await typeAsSessionEnds(" Third edit.")
  const notice = page.getByRole("alert").filter({ hasText: "Your unsaved text is still open here" })
  await notice.waitFor()
  await status(page, /^Signed out$/)
  await page.getByText("First edit. Second edit. Third edit.", { exact: true }).waitFor()
  assert.equal(await page.getByTestId("canvas").locator(".tiptap").getAttribute("contenteditable"), "true")
  assert.equal(await warns(page), true)
  assert.equal(await savedText(), "First edit. Second edit.")

  const opened = context.waitForEvent("page")
  await notice.getByRole("link", { name: "Sign in again in a new tab", exact: true }).click()
  const signIn = await opened
  await signIn.getByLabel("Email", { exact: true }).fill(credentials.email)
  await signIn.getByLabel("Password", { exact: true }).fill(credentials.password)
  await button(signIn, "Sign in").click()
  await button(signIn, "Use a recovery code").click()
  await signIn.getByLabel("Recovery code", { exact: true }).fill(recoveryCode)
  await button(signIn, "Verify").click()
  await signIn.waitForURL(contract)
  await signIn.close()
  await status(page, /^Saved/)
  await notice.waitFor({ state: "hidden" })
  assert.equal(await savedText(), "First edit. Second edit. Third edit.")
  assert.deepEqual(await revisions(), [4, 3, 2, 1])
  assert.equal(await warns(page), false)

  // A colleague with access to the same contract cannot save the text under their name.
  await typeAsSessionEnds(" Private edit.")
  await notice.waitFor()
  await context.clearCookies()
  await context.addCookies(await editor.context().cookies())
  assert.equal((await context.request.get(contract)).status(), 200)
  await page.getByRole("heading", { name: "Draft unavailable", exact: true }).waitFor()
  assert.equal(await savedText(), "First edit. Second edit. Third edit.")
  assert.deepEqual(await revisions(), [4, 3, 2, 1])

  // With everything saved, an ended session closes the draft.
  await editor.goto(contract)
  await editor.getByText("First edit. Second edit. Third edit.", { exact: true }).waitFor()
  await endSession(editor.context())
  await editor.getByRole("heading", { name: "Your session has ended", exact: true }).waitFor()
  assert.equal(await editor.getByText("First edit.").count(), 0)
  await editor.getByRole("link", { name: "Sign in again", exact: true }).click()
  await editor.waitForURL(url => url.pathname === "/sign-in" && url.searchParams.get("next") === new URL(contract).pathname)
} finally {
  await Promise.all([browser.close(), pool.end(), authPool.end()])
}
