// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { saveContract } from "../../../src/server/contracts.ts"
import { readDraft } from "../../../src/lib/contract.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const owner = await ownerContext.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  const button = (page, name) => page.getByRole("button", { name, exact: true })
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Print fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Print fixture project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await owner.goto(project)
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic printable agreement")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const draft = structuredClone(readDraft(null))
  const explanation = "An internal link can be followed in the printable agreement."
  const privateNote = "Private draft discussion must stay within the workspace."
  const paragraph = draft.clauses.services.content[0].content
  paragraph.push({ type: "footnote", attrs: { text: explanation } })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Agreed export" })
  assert(snapshot)
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: "services", reason: "legal", body: privateNote }))
  const newer = structuredClone(draft)
  newer.clauses.services.content[0].content[0].text = "Working revision content only."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: newer })).status, "saved")

  const content = contract + "/versions/" + snapshot.id + "/print/content"
  await owner.route(content, route => route.fulfill({ status: 503, body: "Unavailable" }))
  await owner.goto(contract + "/versions")
  await owner.getByRole("link", { name: "Print view for snapshot Agreed export", exact: true }).click()
  await owner.getByRole("heading", { name: "Print view", exact: true }).waitFor()
  await owner.getByText("Synthetic printable agreement · Agreed export · Revision 2", { exact: true }).waitFor()
  const print = button(owner, "Print or save as PDF")
  assert.equal(await button(owner, "Show PDF pages").count(), 0)
  await owner.getByRole("alert").getByText("Could not load the saved preview.", { exact: true }).waitFor()
  assert(await print.isDisabled())
  assert.equal(await owner.locator('iframe[title="Printable contract"]').isVisible(), false)
  await owner.unroute(content)
  await button(owner, "Refresh preview").click()
  const frame = owner.frameLocator('iframe[title="Printable contract"]')
  await frame.getByRole("heading", { name: "Synthetic printable agreement", exact: true }).waitFor()
  await frame.getByText(explanation, { exact: true }).waitFor()
  assert.equal(await frame.getByText(privateNote, { exact: true }).count(), 0)
  assert.equal(await frame.getByText("Working revision content only.", { exact: true }).count(), 0)
  assert.equal(await frame.getByRole("link", { name: "Business Day", exact: true }).getAttribute("href"), "#clause-definitions")
  await owner.locator('iframe[title="Printable contract"]').evaluate(element => {
    element.contentWindow.print = () => { element.dataset.printed = "true" }
  })
  await print.click()
  await owner.locator('iframe[data-printed="true"]').waitFor()
  assert.equal(owner.url() + "/content", content)

  // The document can finish loading before the page scripts start, for both outcomes.
  async function openWithLateScripts() {
    const scripts = Promise.withResolvers()
    await owner.route("**/_next/static/**/*.js", async route => {
      await scripts.promise
      await route.continue()
    })
    await owner.goto(content.replace("/content", ""), { waitUntil: "commit" })
    await owner.waitForFunction(() => {
      const loaded = document.querySelector('iframe[title="Printable contract"]')?.contentDocument
      return loaded?.readyState === "complete" && loaded.URL !== "about:blank"
    })
    assert(await print.isDisabled())
    scripts.resolve()
  }
  await openWithLateScripts()
  await owner.waitForFunction(() => [...document.querySelectorAll("button")]
    .some(item => item.textContent.trim() === "Print or save as PDF" && !item.disabled))
  await owner.unrouteAll({ behavior: "wait" })
  await owner.route(content, route => route.fulfill({ status: 503, body: "Unavailable" }))
  await openWithLateScripts()
  await owner.getByRole("alert").getByText("Could not load the saved preview.", { exact: true }).waitFor()
  await owner.unrouteAll({ behavior: "wait" })
  const response = await owner.request.get(content)
  assert.equal(response.status(), 200)
  assert.match(response.headers()["cache-control"], /no-store/)
  assert.match(response.headers()["content-security-policy"], /frame-ancestors 'self'/)
  const printable = await ownerContext.newPage()
  await printable.goto(content)
  await printable.emulateMedia({ media: "print" })
  await printable.getByText(explanation, { exact: true }).waitFor()
  const pdf = await printable.pdf({ preferCSSPageSize: true })
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-")

  await reader.goto(contract + "/versions")
  assert.equal(await reader.getByRole("link", { name: "Print view for snapshot Agreed export", exact: true }).count(), 0)
  assert.equal((await reader.request.get(content)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
