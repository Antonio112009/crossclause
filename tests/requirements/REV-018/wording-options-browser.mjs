// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { readProjectLinkMap } from "../../../src/server/project-link-map.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { alignPayment, journal, medium, moveStart, original, payment, proof, short } from "./wording-options-browser-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
page.setDefaultTimeout(15_000)
const origin = process.env.CROSSCLAUSE_URL
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const trial = name => page.locator(`[data-trial-${name}]`)
const option = name => page.locator(`[data-option-${name}]`)
const column = id => page.locator(`[data-option-column="${id}"]`)
const field = id => column(id).locator("[data-option-input]")
const pick = id => page.locator(`[data-option-pick="${id}"]`).click()
const price = page.locator('[data-trial-ai="preview"]')
const answer = page.locator('[data-trial-ai="analysed"]')
const artwork = "The customer may provide final artwork up to 15 days after signature."
const clause = (title, text, target) => ({
  type: "doc", attrs: { title }, content: [{ type: "paragraph", content: [{
    type: "text", text, ...(target && { marks: [{ type: "dependency", attrs: { target, relationship: "obligation" } }] }),
  }] }],
})

async function capture(label) {
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) {
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))))
    await page.screenshot({ path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "options-" + label + ".png" })
  }
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const project = origin + "/workspace/" + organisationId + "/projects/" + scope.projectId
  assert(await createProject(pool, scope, scope.projectId, "Brochure launch"))
  assert(await createContract(pool, scope, "Print agreement"))
  const clauses = {
    services: clause("Delivery", original),
    acceptance: clause("Customer artwork", artwork, "services"),
    payment: clause("Payment", payment, "services"),
    confidentiality: clause("Print approval", proof),
  }
  assert.equal((await saveContract(pool, scope, {
    requestId: randomUUID(), base: 1, draft: { order: Object.keys(clauses), clauses },
  })).revision, 2)
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
  }))
  const before = await readContract(pool, scope)
  const links = (await readProjectLinkMap(pool, scope)).links
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.goto(project + "/map?contract=" + scope.contractId + "&clause=services")
  await trial("open").click()
  const input = trial("input")
  assert.equal(await input.inputValue(), original)
  await input.fill(short)
  await option("add").click()
  assert.equal(await input.inputValue(), original)
  await input.fill(medium)
  await trial("role").selectOption("customer")
  await pick("A")
  assert.equal(await input.inputValue(), short)
  assert.equal(await trial("role").inputValue(), "customer")
  await trial("role").selectOption("supplier")
  const artworkCard = kind => page.locator(`.graph-clause[data-trial-kind="${kind}"]`).filter({ hasText: "Customer artwork" })
  await artworkCard("conflict").waitFor()
  await pick("B")
  assert.equal(await input.inputValue(), medium)
  assert.equal(await trial("role").inputValue(), "supplier")
  await artworkCard("followUp").waitFor()

  await option("compare").click()
  assert.equal(await field("A").inputValue(), short)
  assert.equal(await field("B").inputValue(), medium)
  for (const id of ["A", "B"]) {
    await column(id).locator('[data-party="supplier"][data-level="weaker"]').waitFor()
    await column(id).locator('[data-party="customer"][data-level="stronger"]').waitFor()
  }
  assert.equal(requests().length, 0)
  assert.equal(await column("A").locator("[data-option-conflict]").count(), 1)
  assert.equal(await column("B").locator("[data-option-conflict]").count(), 0)
  await capture("local")

  // Keep both edits while inspecting a linked clause. No request is implicit.
  await column("A").locator("[data-option-show]").click()
  await artworkCard("conflict").getByRole("button").click()
  await page.locator('.graph-clause[data-chosen="true"]').filter({ hasText: "Customer artwork" }).waitFor()
  assert.equal(await input.inputValue(), short)
  await option("compare").click()
  assert.equal(await field("B").inputValue(), medium)
  await trial("quote").click()
  await price.waitFor()
  const firstQuote = await trial("payload").textContent()
  assert(firstQuote.includes(medium) && firstQuote.includes(short))
  // A changed set needs fresh approval, even after returning to the same text.
  for (const invalid of [original, "", short]) {
    await field("B").fill(invalid)
    await option("error").first().waitFor()
    assert.equal(await trial("send").count(), 0)
    assert.equal(await field("A").inputValue(), short)
  }
  await field("B").fill(medium)
  await trial("quote").click()
  await price.waitFor()
  const maximum = (await price.innerText()).match(/£\d+\.\d{2}/)?.[0]
  assert(maximum && Number(maximum.slice(1)) > 0 && (await trial("send").innerText()).includes(maximum))
  const disclosed = await trial("payload").textContent()
  for (const text of [original, short, medium, artwork, proof]) assert(disclosed.includes(text))
  for (const id of Object.values(scope)) assert(!disclosed.includes(id))
  assert.equal(requests().length, 0)
  await capture("price")
  await trial("send").click()
  await answer.waitFor()
  assert.equal(requests().length, 1)
  const [request] = requests()
  assert.equal(disclosed, request.instructions + "\n\n" + request.input)
  const body = JSON.parse(request.input)
  assert.equal(body.role, "supplier")
  assert.equal(body.change.original, original)
  assert.deepEqual(body.change.alternatives, [{ id: "A", text: short }, { id: "B", text: medium }])
  assert.deepEqual(await column("A").locator("[data-trial-suggestion]").allTextContents(), [moveStart])
  assert.deepEqual(await column("B").locator("[data-trial-suggestion]").allTextContents(), [alignPayment])
  await capture("assessment")

  // Follow a conflict with no written reference. It belongs to A alone.
  await column("A").locator("[data-option-conflict]").filter({ hasText: "Print approval" }).click()
  await page.locator('.graph-clause[data-chosen="true"]').filter({ hasText: "Print approval" }).waitFor()
  await pick("B")
  await page.locator(".graph-clause").filter({ hasText: "Print approval" }).waitFor({ state: "detached" })
  await option("compare").click()
  await answer.waitFor()
  assert.equal(requests().length, 1)

  // A joint answer goes stale for every column when one option changes.
  await field("B").fill(original.replace("20 days", "17 days"))
  await answer.waitFor({ state: "hidden" })
  assert.equal(await trial("suggestion").count(), 0)
  await column("B").locator("[data-option-show]").click()
  await option("add").click()
  assert.equal(await input.inputValue(), original)
  await input.fill(original.replace("20 days", "25 days"))
  await option("compare").click()
  assert.equal(await option("column").count(), 3)
  await capture("three")
  await column("C").locator("[data-option-remove]").click()
  await column("C").waitFor({ state: "detached" })
  assert.equal(await option("column").count(), 2)
  await column("A").locator("[data-option-show]").click()
  await trial("close").click()
  await trial("open").click()
  assert.equal(await input.inputValue(), original)
  assert.equal(await page.locator('[data-option-pick="B"]').count(), 0)
  assert.equal(requests().length, 1)
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, before.revision)
  assert.deepEqual(saved.draft, before.draft)
  assert.deepEqual((await readProjectLinkMap(pool, scope)).links, links)
} finally {
  await browser.close()
  await pool.end()
}
