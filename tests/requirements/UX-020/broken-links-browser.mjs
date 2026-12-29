// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { listBrokenLinks } from "../../../src/server/broken-links.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const screenshots = process.env.CROSSCLAUSE_OVERVIEW_SCREENSHOTS
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const browser = await chromium.launch()
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true })
const counts = page => page.getByRole("list", { name: "Work in this organisation", exact: true })
const count = (page, value) => counts(page).getByRole("link", { name: `Broken links ${value}`, exact: true })
const directory = page => page.getByRole("region", { name: "Broken links", exact: true })
const text = value => ({ type: "text", text: value })
const link = target => ({ type: "reference", attrs: { target } })
const field = (id, wording) => ({ type: "textVariable", attrs: referenceVariable(id, wording) })
const clauseId = () => "clause-" + randomUUID()

function draftOf(clauses) {
  return { order: Object.keys(clauses), clauses: Object.fromEntries(Object.entries(clauses).map(([id, [title, ...content]]) =>
    [id, { type: "doc", attrs: { title }, content: [{ type: "paragraph", content }] }])) }
}
async function save(contract, base, clauses) {
  assert.equal((await saveContract(pool, contract, { base, requestId: randomUUID(), draft: draftOf(clauses) })).status, "saved")
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const project = async name => {
    const scope = { organisationId, actorId, projectId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    return scope
  }
  const create = async (scope, title) => {
    const contract = { ...scope, contractId: randomUUID() }
    assert(await createContract(pool, contract, title))
    return contract
  }
  const [orders, framework] = [await project("Orders"), await project("Confidential framework")]
  const [order, schedule, terms] = [
    await create(orders, "Order form"), await create(orders, "Price schedule"), await create(framework, "Hidden terms")]
  const [parties, fees, rates, index, cap, scope] = Array.from({ length: 6 }, clauseId)
  const [toRates, toCap] = [randomUUID(), randomUUID()]

  const scheduleIndex = { [index]: ["Index", text("See "), link(rates), text(" and "), link("business-day:" + index), text(".")] }
  await save(schedule, 1, { ...scheduleIndex, [rates]: ["Rates", text("Synthetic rates.")] })
  await save(terms, 1, { [scope]: ["Scope", text("Synthetic scope.")], [cap]: ["Ceiling", text("Synthetic ceiling.")] })
  const orderForm = {
    [parties]: ["Parties", text("Synthetic parties.")],
    [fees]: ["Fees", text("Subject to "), link(parties), text(" the client pays the "), field(toRates, "scheduled rates"),
      text(" up to "), field(toCap, "the ceiling"), text(".")],
  }
  await save(order, 1, orderForm)
  for (const [id, target, clause] of [[toRates, schedule, rates], [toCap, terms, cap]]) {
    assert(await linkContractClause(pool, order, { id, projectId: target.projectId, contractId: target.contractId, clause,
      revision: 2, relationship: "obligation", wording: "a link" }))
  }
  await owner.reload()
  await count(owner, 0).waitFor()

  // Working links count for nothing until their clauses go.
  await save(schedule, 2, scheduleIndex)
  await save(terms, 2, { [scope]: ["Scope", text("Synthetic scope.")] })
  const { [parties]: _, ...withoutParties } = orderForm
  await save(order, 2, withoutParties)
  await owner.reload()
  await count(owner, 4).waitFor()
  const waiting = await owner.locator(".attention-list > li > p > strong").allTextContents()
  assert.deepEqual(waiting, ["Order form", "Price schedule", "Hidden terms"])
  const orderHref = `${organisation}/projects/${orders.projectId}/contracts/${order.contractId}`
  const reason = owner.getByRole("list", { name: "Order form", exact: true }).getByRole("link", { name: "3 broken links", exact: true })
  assert.equal(new URL(await reason.getAttribute("href"), origin).href, `${orderHref}?clause=${fees}`)
  await capture(owner, "broken-links-overview")
  await count(owner, 4).click()
  await owner.waitForURL(organisation + "/questions#broken-links")
  assert.equal(await directory(owner).getByRole("link", { name: "Clause 1 · Fees", exact: true }).count(), 3)
  assert.equal(await directory(owner).getByRole("link", { name: "Clause 1 · Index", exact: true }).count(), 1)
  await directory(owner).getByText("in “scheduled rates”", { exact: true }).waitFor()
  await directory(owner).getByText("in “the ceiling”", { exact: true }).waitFor()
  await capture(owner, "broken-links-directory")
  await owner.setViewportSize({ width: 390, height: 800 })
  assert(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await owner.setViewportSize({ width: 1440, height: 900 })
  await directory(owner).getByRole("link", { name: "Clause 1 · Fees", exact: true }).first().click()
  await owner.locator(".outline-item[aria-current=location]").getByText("Fees", { exact: true }).waitFor()

  // Flags come before broken links and broken links before questions, whatever was saved last.
  const flagged = await create(orders, "Flagged annex")
  const { draft: { order: [first] } } = await readContract(pool, flagged)
  assert(await createClauseNote(pool, flagged, { id: randomUUID(), revision: 1, clause: first, reason: "client", body: "Check this term." }))
  await create(orders, "Question draft")
  await owner.goto(organisation)
  await owner.getByRole("list", { name: "Question draft", exact: true }).getByRole("link", { name: /open questions?$/ }).waitFor()
  assert.deepEqual(await owner.locator(".attention-list > li > p > strong").allTextContents(),
    ["Flagged annex", "Order form", "Price schedule", "Hidden terms", "Question draft"])

  for (const role of ["editor", "reviewer"]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    const email = `links-${role}@example.test`
    await owner.goto(`${organisation}/projects/${orders.projectId}/people`)
    await registerColleague(owner, page, { name: "Links " + role, email, role, password })
    await enrolFirstSession(page, { origin, email, password })
    await page.goto(organisation)
    await counts(page).waitFor()
    if (role === "editor") await count(page, 3).waitFor()
    else assert.equal(await counts(page).getByText(/Broken links/).count(), 0)
    await page.goto(organisation + "/questions")
    await page.getByRole("heading", { name: "Open clause flags", exact: true }).waitFor()
    assert.equal(await directory(page).count(), role === "editor" ? 1 : 0)
    const html = await (await page.request.get(organisation + "/questions")).text()
    assert(!html.includes("the ceiling") && !html.includes("Hidden terms"))
    await context.close()
  }

  // A failed list reads as unavailable, never as zero.
  await admin.query("REVOKE SELECT ON crossclause.contract_clause_link FROM crossclause_app")
  try {
    await owner.goto(organisation)
    await counts(owner).getByRole("status").getByText("Unavailable", { exact: true }).waitFor()
    assert.equal(await count(owner, 0).count(), 0)
    await owner.goto(organisation + "/questions")
    await directory(owner).getByRole("status").getByText("Broken links are temporarily unavailable.", { exact: true }).waitFor()
  } finally {
    await admin.query("GRANT SELECT ON crossclause.contract_clause_link TO crossclause_app")
  }

  await save(order, 3, { [fees]: ["Fees", text("The client pays the "), field(toRates, "scheduled rates"), text(".")] })
  await owner.goto(organisation)
  await count(owner, 2).waitFor()
  await save(order, 4, { [fees]: ["Fees", text("The client pays the agreed rates.")] })
  await save(schedule, 3, { [index]: ["Index", text("Synthetic index.")] })
  await owner.reload()
  await count(owner, 0).waitFor()
  await owner.goto(organisation + "/questions")
  await directory(owner).getByText("No broken links.", { exact: true }).waitFor()
  await save(order, 5, withoutParties)
  assert.equal((await listBrokenLinks(pool, orders)).length, 1)
  await admin.query("UPDATE crossclause.project SET archived_at = now() WHERE project_id = $1", [orders.projectId])
  assert.deepEqual(await listBrokenLinks(pool, orders), [])
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
