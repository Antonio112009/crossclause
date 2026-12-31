// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseDocumentView } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { finding, journal, material } from "./semantic-impact-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.setDefaultTimeout(9000)
const origin = process.env.CROSSCLAUSE_URL
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const button = name => page.locator(`[data-si-action="${name}"]`)
const state = value => page.locator(`[data-semantic-impact="${value}"]`).waitFor()
const clause = (title, text, ...rest) => ({ type: "doc", attrs: { title },
  content: [{ type: "paragraph", content: [{ type: "text", text }, ...rest] }] })

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Print project"))
  assert(await createContract(pool, scope, "Print agreement"))
  const source = "Deliver the printed brochures within 20 days after signature."
  const clauses = {
    services: clause("Delivery", source),
    acceptance: clause("Customer materials", material),
    payment: clause("Payment", "Payment follows delivery under ", { type: "reference", attrs: { target: "services" } }),
    confidentiality: clause("Confidentiality", "Commercial terms remain confidential."),
  }
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  // A recorded path leaves the agreement and returns through a local-only
  // schedule. The semantic review must neither leak that path nor repeat it.
  const schedule = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, schedule, schedule.projectId, "Outside scope"))
  assert(await createContract(pool, schedule, "Private schedule"))
  async function cite(actor, target, wording) {
    const id = randomUUID()
    assert(await linkContractClause(pool, actor, { id, projectId: target.projectId, contractId: target.contractId,
      revision: 2, clause: "services", relationship: "obligation", wording }))
    return { type: "textVariable", attrs: referenceVariable(id, wording) }
  }
  const terms = clause("Production", "Private packaging deadline follows ", await cite(schedule, scope, "delivery"))
  assert.equal((await saveContract(pool, schedule, { requestId: randomUUID(), base: 1,
    draft: { order: ["services"], clauses: { services: terms } } })).revision, 2)
  clauses.termination = clause("End of work", "Work ends on completion of ", await cite(scope, schedule, "packaging"))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2,
    draft: { order: Object.keys(clauses), clauses } })).revision, 3)
  const from = source.indexOf("20 days") + 1
  const proposal = await recordClauseProposal(pool, scope, {
    id: randomUUID(), revision: 3, clause: "services", range: { from, to: from + 7 },
    original: "20 days", replacement: "10 days", reason: "Private cost estimate.", expectedEffect: "Earlier delivery.",
    scenario: "", sources: [],
  })
  assert.equal(proposal.status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
  }))
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const path = `/workspace/${organisationId}/projects/${scope.projectId}/contracts/${scope.contractId}`
  async function openProposal() {
    await page.goto(origin + path + "/proposals?clause=services")
    await page.getByLabel("Decision for proposal " + proposal.number, { exact: true }).selectOption("accepted")
    await page.getByRole("button", { name: "Review selected decisions" }).click()
    await state("idle")
  }
  await openProposal()
  const known = page.locator("[data-pi-check]")
  assert.equal(await known.count(), 3)
  await button("preview").click()
  await state("preview")
  const cost = await page.locator("[data-si-cost]").innerText()
  assert(Number(cost.slice(1)) > 0 && (await button("send").innerText()).includes(cost))
  const preview = await page.locator("[data-si-payload]").textContent()
  assert(!preview.includes("Private packaging deadline") && !preview.includes("Private schedule"))
  assert(preview.includes(material) && !preview.includes("Private cost estimate.") && !preview.includes("Earlier delivery."))
  await button("send").press("Escape")
  await state("idle")
  assert.equal(requests().length, 0)
  assert.equal((await readAiPolicy(pool, scope)).reservedPence, 0)

  await button("preview").click()
  await button("send").click()
  await state("invalidReview")
  assert.equal(requests().length, 1)
  assert((await page.locator("[data-si-cost]").innerText()).includes("£0.01"))
  assert(await known.first().isVisible())
  assert(!(await page.locator("body").innerText()).includes("Invented customer obligation."))

  await button("preview").click()
  await button("send").click()
  await state("analysed")
  const [request] = requests()
  assert.equal(preview, request.instructions + "\n\n" + request.input)
  assert.deepEqual(JSON.parse(request.input).clauses.map(c => c.candidate), [false, true, false, true, true])
  const hit = page.locator("[data-si-finding]")
  assert.equal(await hit.count(), 1)
  assert.equal(await hit.locator("del").innerText(), "20 days")
  assert.equal(await hit.locator("ins").innerText(), "10 days")
  assert.equal(await hit.locator("blockquote").innerText(), material)
  for (const text of [finding.reason, finding.effect, finding.check]) assert((await hit.innerText()).includes(text))
  assert.deepEqual(await hit.locator("a").evaluateAll(nodes => nodes.map(a => a.getAttribute("href"))),
    ["services", "acceptance"].map(clause => path + "?revision=3&clause=" + clause))
  // The old finding may still be visible on the frame in which the
  // refresh starts. Wait for the new local scan before counting its rows.
  const [refreshed] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "POST" &&
      Boolean(response.request().headers()["next-action"])),
    page.getByRole("button", { name: "Refresh linked clauses" }).click(),
  ])
  await refreshed.finished()
  await page.locator('[data-proposal-impact="ready"]').waitFor()
  await hit.waitFor()
  assert.equal(requests().length, 2)
  assert.equal(await known.count(), 3)
  await button("close").click()
  await button("preview").click()
  await button("send").click()
  await state("analysed")
  await page.getByText(/AI found no additional dependencies/).waitFor()
  assert.equal(await hit.count(), 0)
  await button("close").click()
  assert.equal(requests().length, 3)

  // One review, two independent decisions. Saving either is local to the app.
  await button("preview").click()
  await button("send").click()
  await state("analysed")
  assert.equal(await hit.count(), 2)
  const materials = page.locator('[data-si-finding="C2"]')
  const confidentiality = page.locator('[data-si-finding="C4"]')
  assert.match(await materials.locator("summary").textContent(), /Customer materials depends on § 1 Delivery/)
  await materials.locator('[data-si-action="confirm"]').press("Enter")
  await known.nth(3).waitFor({ state: "attached" })
  await materials.locator('[data-si-decision="confirmed"]').waitFor()
  const map = await materials.locator(".si-decision a").getAttribute("href")
  assert.equal(map, `/workspace/${organisationId}/projects/${scope.projectId}/map?contract=${scope.contractId}&clause=acceptance`)
  await confidentiality.locator("summary").click()
  await confidentiality.locator('[data-si-action="reject"]').click()
  await confidentiality.locator('[data-si-decision="rejected"]').waitFor()
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await page.locator("[data-semantic-impact]").screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "decisions.png",
  })
  assert.equal(await hit.locator("button").count(), 0)
  assert.equal(await known.count(), 4)
  assert.equal(requests().length, 4)
  await button("close").click()

  // Saved links are picked up without an AI request. If another explicit
  // review returns the same rejected pair, show the private decision.
  await openProposal()
  assert.equal(await known.count(), 4)
  assert.equal(await known.locator(`a[href="${path}?revision=3&clause=acceptance"]`).count(), 1)
  assert.equal(await known.locator('a[href$="clause=confidentiality"]').count(), 0)
  assert.equal(requests().length, 4)
  await button("preview").click()
  await button("send").click()
  await state("analysed")
  assert.equal(await hit.count(), 1)
  await confidentiality.locator('[data-si-decision="rejected"]').waitFor()
  assert.equal(await hit.locator("button").count(), 0)
  await button("close").click()
  assert.equal((await readContract(pool, scope)).revision, 3)
  await page.getByRole("button", { name: "Confirm decisions", exact: true }).click()
  await page.waitForFunction(() => !document.querySelector("[data-proposal-impact]"))
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 4)
  assert.equal(saved.draft.clauses.acceptance.content[0].content[0].text, material)
  assert.equal(saved.draft.clauses.services.content[0].content[0].text, source.replace("20", "10"))
  assert.equal(requests().length, 5)

  // The confirmed dependency follows the two clauses across revisions in both maps.
  await page.goto(origin + path + "?clause=acceptance")
  await page.locator(".outline-item[aria-current=location]").getByText("Customer materials", { exact: true }).waitFor()
  await chooseDocumentView(page, "Link map")
  await page.getByRole("button", { name: "Edit impact", exact: true }).click()
  const card = page.getByRole("region", { name: "Relies on", exact: true }).locator("[data-semantic-link]")
  await card.getByText("Delivery", { exact: true }).waitFor()
  await card.locator(".link-warning").waitFor()
  const linkId = await card.getAttribute("data-semantic-link")

  await page.goto(origin + map)
  await page.locator('.graph-clause[data-chosen="true"] button').first().press("Enter")
  const dependency = page.locator(".graph-details [data-semantic-link]")
  await dependency.locator(".link-warning").waitFor()
  assert.equal(await dependency.count(), 1)
  assert.equal(await dependency.getAttribute("data-semantic-link"), linkId)
  assert(!(await page.locator("body").innerText()).includes(finding.reason))
  if (process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE) await page.screenshot({
    path: process.env.CROSSCLAUSE_TEST_PANEL_CAPTURE + "map.png",
  })
  await dependency.locator("[data-remove-semantic]").click()
  await page.waitForSelector("[data-cancel-remove-semantic]:focus")
  await page.keyboard.press("Escape")
  await page.waitForSelector("[data-remove-semantic]:focus")
  await dependency.locator("[data-remove-semantic]").click()
  await dependency.locator("[data-confirm-remove-semantic]").click()
  await dependency.waitFor({ state: "detached" })
  assert.equal((await readContract(pool, scope)).revision, 4)
  assert.equal(requests().length, 5)
} finally {
  await browser.close()
  await pool.end()
}
