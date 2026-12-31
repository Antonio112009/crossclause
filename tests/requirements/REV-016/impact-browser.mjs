// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { journal, reason, replacements, statements } from "./impact-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const origin = process.env.CROSSCLAUSE_URL
const page = await browser.newPage({ viewport: { width: 1400, height: 910 } })
page.setDefaultTimeout(9000)
const mi = (name, value) => page.locator(value ? `[data-mi-${name}="${value}"]` : `[data-mi-${name}]`)
const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const capture = async label => {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) {
    await page.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "impact-" + label + ".png" })
  }
}
const path = scope => `/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${scope.contractId}`
const href = (scope, clause = "services") => path(scope) + "?revision=2&clause=" + clause
const text = value => ({ type: "text", text: value })
const term = (title, ...content) => ({ type: "doc", attrs: { title }, content: [{ type: "paragraph", content }] })

async function revise(scope, clauses) {
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
}

async function citeSchedule(scope, schedule) {
  const id = randomUUID()
  assert(await linkContractClause(pool, scope, { ...schedule, id, clause: "services", revision: 2,
    relationship: "obligation", wording: "the schedule" }))
  return { type: "textVariable", attrs: referenceVariable(id, "the schedule") }
}

try {
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const owner = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1) }
  const titles = ["Services agreement", "Insurance schedule"]
  const documents = titles.map(() => ({ ...owner, projectId: randomUUID(), contractId: randomUUID() }))
  const [agreement, schedule] = documents
  for (const [i, scope] of documents.entries()) {
    assert(await createProject(pool, scope, scope.projectId, ["Studio launch", "Supplier onboarding"][i]))
    assert(await createContract(pool, scope, titles[i]))
  }
  await revise(schedule, { services: term("Certificate of cover", text(statements[1])) })
  await revise(agreement, {
    services: term("Insurance obligations", text(statements[0] + " See "), await citeSchedule(agreement, schedule), text(".")),
  })
  // An accessible third project is outside the AI grant. Its incoming dependencies
  // belong in the local impact preview only. Repeating the same wording creates no link.
  const dependent = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, dependent, dependent.projectId, "Site access"))
  assert(await createContract(pool, dependent, "Site mobilisation agreement"))
  const direct = "Access depends on the certificate in "
  const indirect = "Payment falls due on access under "
  await revise(dependent, {
    services: term("Site mobilisation", text(direct), await citeSchedule(dependent, schedule), text(".")),
    payment: term("Initial payment", text(indirect), { type: "reference", attrs: { target: "services" } }, text(".")),
    acceptance: term("Site induction", text("Arrange induction on payment under "), { type: "reference", attrs: { target: "payment" } }, text(".")),
    confidentiality: term("Visitor records", text("Keep attendance at "), { type: "reference", attrs: { target: "acceptance" } }, text(" confidential.")),
    termination: term("Independent wording", text(statements[1])),
  })
  const before = await readContract(pool, dependent)
  const run = request => runContractTest(pool, agreement, "synthetic-secret", request)
  const previous = { kind: "confirmed", text: "Our insurance is active.", source: "Private broker email" }
  const current = { text: "Our insurance has lapsed.", source: "Private finance note" }
  const result = await run({ action: "remember", fact: { ...previous, clientId: null } })
  assert.equal(result.status, "memory")
  const fact = result.facts.find(row => row.text === previous.text)
  const saved = await run({ action: "save", revision: 2, definition: {
    title: "Cover before commencement", role: "supplier", clause: "services", baseline: 2,
    expectation: "Ensure the supplier can produce a certificate.",
    facts: [{ ...previous, party: "company", memory: { id: fact.id, version: fact.version } }],
  } })
  assert.equal(saved.status, "saved")
  assert(await saveAiPolicy(pool, owner, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document", "deal"],
    projectIds: documents.map(row => row.projectId), maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
    routes: { defaultModel: "gpt-6.3-astra", overrides: { review: "gpt-6.2-sol" }, defaultDepth: "low", depths: { review: "medium" } },
  }))

  await page.goto(page.url() + "/memory")
  await page.locator('[data-md-tab="facts"]').click()
  const card = page.locator(`[data-md-fact="${fact.id}"]`)
  await card.locator("[data-md-edit]").click()
  await card.locator("[data-md-text]").fill(current.text)
  await card.locator("[data-md-source]").fill(current.source)
  await card.locator("[data-md-save]").click()
  await mi("notice").waitFor()
  await mi("show").click()
  const selected = mi("agreement", agreement.contractId)
  assert(await selected.locator('[data-mi-clause="services"]').isChecked())
  assert((await selected.innerText()).includes(saved.test.definition.title))
  assert.deepEqual(await page.locator(".mi-delta .md-fact-text p").allTextContents(), [previous.text, current.text])
  assert.equal(requests().length, 0)
  await capture("scan")
  await mi("preview").click()
  await mi("confirm").waitFor()
  const price = await mi("total").innerText()
  assert(price.startsWith("£") && Number(price.slice(1)) > 0)
  assert((await mi("confirm").innerText()).includes(price))
  assert.equal(await mi("passage").count(), 2)
  for (const [i, scope] of documents.entries()) {
    const passage = mi("passage", "C" + (i + 1))
    assert((await passage.innerText()).includes(statements[i]))
    assert.equal(await passage.locator("a").first().getAttribute("href"), href(scope))
  }
  assert.equal(await mi("passage", "C1").locator("a").nth(1).getAttribute("href"), href(schedule))
  const preview = await mi("payload").textContent()
  for (const hidden of [previous.source, current.source, saved.test.definition.title, saved.test.definition.expectation, fact.id,
    direct, indirect, dependent.contractId]) {
    assert(!preview.includes(hidden))
  }
  assert.equal(requests().length, 0)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  await capture("preview")

  await mi("confirm").click()
  const risk = mi("risk", "high")
  await risk.waitFor()
  assert.equal(requests().length, 1)
  const [request] = requests()
  assert.equal(preview, request.instructions + "\n\n" + request.input)
  assert.equal(request.model, "gpt-6.2-sol")
  const input = JSON.parse(request.input)
  assert.deepEqual([input.previous.text, input.current.text], [previous.text, current.text])
  assert((await risk.innerText()).includes(reason))
  assert((await page.locator(".mi-root aside").innerText()).includes("£0.01"))
  assert.equal(await mi("edit").count(), 2)
  for (const [i, scope] of documents.entries()) {
    const quote = risk.locator("blockquote").nth(i)
    assert.equal(await quote.locator("a").getAttribute("href"), href(scope))
    assert.equal(await quote.locator("p").innerText(), statements[i])
    const edit = mi("edit", "C" + (i + 1))
    assert.equal(await edit.locator("del").innerText(), statements[i])
    assert.equal(await edit.locator("ins").innerText(), replacements[i])
    assert.equal((await readContract(pool, scope)).revision, 2)
  }
  const impact = page.locator('[data-proposal-impact="ready"]')
  await mi("overview").click()
  await impact.waitFor()
  assert.match(await impact.innerText(), /2 edits · 2 clauses · 2 agreements/)
  assert.doesNotMatch(await impact.innerText(), /proposalImpact\./)
  assert(await impact.evaluate(node => node.parentElement === document.activeElement))
  const changed = impact.locator("[data-pi-changed]")
  const checks = impact.locator("[data-pi-check]")
  assert.equal(await changed.count(), 2)
  assert.equal(await checks.count(), 4)
  assert.equal(await checks.last().isVisible(), false)
  await impact.getByText("1 more linked clause", { exact: true }).click()
  assert(await checks.last().isVisible())
  await impact.getByText("1 more linked clause", { exact: true }).click()
  const targets = await Promise.all((await changed.all()).map(row => row.locator("a").first().getAttribute("href")))
  assert.deepEqual(targets.sort(), [href(agreement), href(schedule)].sort())
  const locations = new Map()
  for (const row of await checks.all()) locations.set(await row.locator("a").first().getAttribute("href"), row)
  for (const [clause, wording] of [["services", direct], ["payment", indirect]]) {
    const location = locations.get(href(dependent, clause))
    assert(location)
    const details = location.locator("details").first()
    if (!await details.evaluate(element => element.open)) await details.locator("summary").first().click()
    assert((await location.innerText()).includes(wording.trim()))
    await details.locator(`a[href="${href(schedule)}"]`).waitFor()
    if (clause === "payment") assert(await details.locator(`a[href="${href(dependent)}"]`).isVisible())
  }
  assert.equal(requests().length, 1)
  assert(await mi("accept").isDisabled())
  await impact.scrollIntoViewIfNeeded()
  await capture("dependencies")
  await risk.scrollIntoViewIfNeeded()
  await capture("report")
  await mi("ack").check()
  await mi("accept").click()
  await mi("saved").waitFor()
  for (const [i, scope] of documents.entries()) {
    const link = mi("saved").locator(`a[href="${path(scope)}#checks"]`)
    assert((await link.innerText()).includes("r3"))
    const revised = await readContract(pool, scope)
    assert.equal(revised.revision, 3)
    assert(JSON.stringify(revised.draft).includes(replacements[i]))
  }
  const after = await readContract(pool, dependent)
  assert.equal(after.revision, 2)
  assert.deepEqual(after.draft, before.draft)
  assert.deepEqual((await run({ action: "list" })).tests[0].definition, saved.test.definition)
  assert.equal(requests().length, 1)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 1)
  await capture("saved")
} catch (error) {
  console.error((await page.locator('[role="alert"]').allTextContents()).join(" ").slice(0, 180))
  await capture("error")
  throw error
} finally {
  await Promise.all([browser.close(), pool.end()])
}
