// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { changeContractReviewDates, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { assessment, caseUrl, journal, question, sectionText, sectionUrl, summary } from "./research-fixture.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const external = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project Juniper"))
  assert(await createContract(pool, scope, "Private agreement", undefined, { code: "EW", customName: null }))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const draft = { order: ["services", "payment"], clauses: {
    services: paragraph("Liability is limited at the supplier's discretion."),
    payment: paragraph("Use the secret invoice code when paying."),
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert.equal((await changeContractReviewDates(pool, scope, { requestId: randomUUID(), base: 2,
    dates: { assessment, execution: "2025-07-01" } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["chat", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "clause"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const proposals = async () => (await readClauseProposals(pool, scope, { clause: "services" })).entries
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId)
  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  const open = button(page.locator(".document-actions"), "Chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const preview = chat.locator("[data-research=preview]")
  const answer = chat.locator("[data-research=answer]")
  const edit = chat.locator("[data-agent-edit]")
  async function checkLink(parent, href) {
    const link = parent.locator(`a[href="${href}"]`)
    await link.waitFor()
    assert.equal(await link.getAttribute("target"), "_blank")
    assert.equal(await link.getAttribute("referrerpolicy"), "no-referrer")
  }
  async function readSection(parent, id, number) {
    const section = parent.locator(`[data-statute="${id}"]`)
    await checkLink(section, sectionUrl(number))
    await section.locator("summary").click()
    assert((await section.locator("blockquote").innerText()).includes(sectionText(number)))
  }

  await open.click()
  await button(chat, "Tools").click()
  await chat.getByRole("menuitem", { name: "Research", exact: true }).click()
  await chat.getByRole("textbox", { name: "Your request" }).fill(question)
  assert(await button(chat, "Look up sources").isDisabled())
  assert.equal(await button(chat, "Send to OpenAI").count(), 0)
  assert.deepEqual(requests(), [])
  await chat.getByRole("button", { name: /^Attach clause /i }).click()
  const topic = chat.getByRole("combobox", { name: "Research topic" })
  assert.equal(await topic.inputValue(), "liability")
  await topic.selectOption("payment")
  await chat.getByText('"Late Payment of Commercial Debts"', { exact: true }).waitFor()
  await topic.selectOption("liability")
  await chat.getByText('"Unfair Contract Terms Act"', { exact: true }).waitFor()
  for (const domain of ["www.legislation.gov.uk", "caselaw.nationalarchives.gov.uk"]) {
    await chat.getByText(domain, { exact: true }).waitFor()
  }
  assert.deepEqual(requests(), [])
  await button(chat, "Look up sources").click()
  await checkLink(preview, caseUrl)
  await checkLink(preview, "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/")
  await checkLink(preview, "https://caselaw.nationalarchives.gov.uk/open-justice-licence/version/2")
  assert((await preview.innerText()).includes(assessment))
  await readSection(preview, "S1", 3)
  await readSection(preview, "S2", 11)
  const lookup = requests()
  const params = new URLSearchParams({ query: '"Unfair Contract Terms Act"', order: "relevance", per_page: "10", to: assessment })
  for (const court of ["ewca/civ", "uksc", "ewhc/comm"]) params.append("court", court)
  assert.deepEqual(lookup.slice().sort(), [
    ["GET", sectionUrl(3) + "/data.xml", "error"], ["GET", sectionUrl(11) + "/data.xml", "error"],
    ["GET", "https://caselaw.nationalarchives.gov.uk/atom.xml?" + params, "error"],
  ].sort())
  const budget = await readAiPolicy(pool, scope)
  assert.equal(budget.spentPence + budget.reservedPence, 0)

  await button(chat, "Send to OpenAI").click()
  await answer.locator("[data-risk-source=S1]").waitFor()
  assert.equal(await answer.locator("[data-risk-source=S2]").count(), 0)
  await edit.locator("[data-edit-source=S2]").waitFor()
  assert.equal(await edit.locator("[data-edit-source=S1]").count(), 0)
  const sent = [...lookup, ["POST", "https://api.openai.com/v1/responses", "error"]]
  assert.deepEqual(requests(), sent)
  const charged = await readAiPolicy(pool, scope)
  assert(charged.spentPence > 0 && charged.reservedPence === 0)
  assert.deepEqual(await proposals(), [])
  assert.equal((await readContract(pool, scope)).revision, 3)

  await page.reload()
  await open.click()
  await chat.getByText(summary, { exact: true }).waitFor()
  await checkLink(answer, caseUrl)
  await answer.getByText(/\[2020\] EWCA Civ 1/).waitFor()
  await readSection(answer, "S1", 3)
  await chat.getByRole("button", { name: /Review edits/ }).click()
  await readSection(edit, "S2", 11)
  await button(edit, "Accept").click()
  assert.equal((await readContract(pool, scope)).revision, 3)
  await button(edit, "Confirm acceptance").click()
  await edit.getByText("Applied in revision 4").waitFor()
  const revision = await readContract(pool, scope)
  assert.deepEqual(revision.draft.clauses.services, paragraph("Liability is limited by written agreement of both parties."))
  assert.deepEqual(revision.draft.clauses.payment, draft.clauses.payment)
  const team = await proposals()
  assert.equal(team.length, 1)
  assert.deepEqual(team[0].sources.map(source => source.reference), [sectionUrl(11)])
  for (const privateText of [question, summary, sectionUrl(3), caseUrl, sectionText(11)]) {
    assert(!JSON.stringify(team).includes(privateText))
  }
  assert.deepEqual(requests(), sent)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
