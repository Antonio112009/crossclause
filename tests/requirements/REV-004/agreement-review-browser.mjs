// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { manageLegalBookmarks } from "../../../src/server/legal-bookmarks.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, findings, journal, question, summary } from "./agreement-review-fixture.mjs"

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
  assert(await createProject(pool, scope, scope.projectId, "Studio commissions"))
  assert(await createContract(pool, scope, "Design services agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, index) => [order[index], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  const [session] = await openDocumentConversations(pool, scope)
  const history = "Private discussion of our negotiation strategy"
  const internal = "Internal reminder about the client"
  const personal = "Personal research note about the meeting"
  assert(await answerDocumentConversation(pool, scope, { id: randomUUID(), conversation: session.id, revision: 2, text: history }))
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: internal }))
  assert.equal((await manageLegalBookmarks(pool, scope, { type: "add", title: "Reference for later", note: personal,
    url: "https://www.legislation.gov.uk/ukpga/1977/50/section/3" })).status, "ok")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const proposals = async clause => (await readClauseProposals(pool, scope, { clause })).entries
  const urlOfContract = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(urlOfContract)
  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  const open = button(page.locator(".document-actions"), "Chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const preview = chat.locator("[data-review-preview]")
  const report = chat.locator("[data-agreement-review]")
  const conflict = chat.locator("[data-review-finding][data-kind=contradiction][data-severity=high]")
  const risk = chat.locator("[data-review-finding][data-kind=risk][data-severity=medium]")
  await open.click()
  await chat.getByText(history, { exact: true }).waitFor()
  await button(chat, "Tools").click()
  await chat.getByRole("menuitem", { name: "Review agreement", exact: true }).click()
  await chat.getByRole("textbox", { name: "Your request" }).fill(question)
  await button(chat, "Preview request").click()
  const inspect = preview.getByText("Inspect the exact text", { exact: true })
  await inspect.click()
  const input = await preview.locator("details").filter({ hasText: "Inspect the exact text" }).locator("p").last().innerText()
  assert.deepEqual(JSON.parse(input), { question, agreement })
  await inspect.click()
  assert.deepEqual(requests(), [])
  await button(preview, "Send to OpenAI").click()
  await report.waitFor()
  await chat.getByText(summary, { exact: true }).waitFor()
  const sent = requests()
  assert.equal(sent.length, 1)
  const [{ method, url, redirect, payload }] = sent
  assert.deepEqual([method, url, redirect], ["POST", "https://api.openai.com/v1/responses", "error"])
  assert.equal(payload.model, "gpt-6.3-astra")
  assert.equal(payload.input, input)
  assert.equal(payload.store, false)
  assert.deepEqual(payload.tools, [])
  for (const excluded of [history, internal, personal, ...order, session.id]) assert(!JSON.stringify(payload).includes(excluded))
  const charged = await readAiPolicy(pool, scope)
  assert(charged.spentPence > 0 && charged.reservedPence === 0)

  for (const [index, finding] of [conflict, risk].entries()) {
    await finding.getByText(findings[index].title, { exact: true }).waitFor()
    assert.equal(await finding.getAttribute("data-status"), index === 0 ? "pending" : "question")
    assert.deepEqual(await finding.locator("[data-review-evidence] blockquote").allTextContents(),
      findings[index].evidence.map(item => item.quote))
  }
  await risk.getByText(findings[1].question, { exact: true }).waitFor()
  assert.equal(await risk.locator("[data-review-edit]").count(), 0)
  const filter = chat.getByRole("combobox", { name: "Affected party" })
  await filter.selectOption({ label: "Supplier" })
  await risk.waitFor({ state: "hidden" })
  await conflict.waitFor()
  const edits = conflict.locator("[data-review-edit]")
  assert.deepEqual(await edits.locator("del").allTextContents(), ["30 days", "21 days"])
  assert.deepEqual(await edits.locator("ins").allTextContents(), ["14 days", "14 days"])
  assert.equal(await button(conflict, "Accept").count(), 0)

  await page.reload()
  await open.click()
  await button(conflict, "Accept all edits").click()
  assert.equal((await readContract(pool, scope)).revision, 2)
  for (const clause of order.slice(0, 2)) assert.deepEqual(await proposals(clause), [])
  const impact = conflict.locator('[data-proposal-impact="ready"]')
  await impact.waitFor()
  assert.equal(await impact.locator("[data-pi-changed]").count(), 2)
  assert.deepEqual(await impact.locator(".pi-change ins").allTextContents(), ["14 days", "14 days"])
  await button(conflict, "Confirm acceptance").click()
  await conflict.getByText("Applied in revision 3", { exact: true }).waitFor()
  const revised = await readContract(pool, scope)
  assert.equal(revised.revision, 3)
  assert.deepEqual(revised.draft.order, order)
  for (const [index, clause] of order.entries()) {
    const expected = structuredClone(clauses[clause])
    const edit = findings[0].edits[index]
    if (edit) {
      expected.content[0].content[0].text = agreement[index].text.replace(edit.original, edit.replacement)
      const entries = await proposals(clause)
      assert.deepEqual(entries.map(entry => [entry.status, entry.revision, entry.original, entry.replacement]),
        [["accepted", 2, edit.original, edit.replacement]])
      for (const omitted of [question, summary, findings[0].risk, findings[1].question]) assert(!JSON.stringify(entries).includes(omitted))
    }
    assert.deepEqual(revised.draft.clauses[clause], expected)
  }
  await page.reload()
  await open.click()
  await conflict.getByText("Applied in revision 3", { exact: true }).waitFor()
  assert.equal(await conflict.getAttribute("data-status"), "accepted")
  assert.equal(await button(conflict, "Accept all edits").count(), 0)
  await risk.getByText(findings[1].question, { exact: true }).waitFor()
  assert.deepEqual(await conflict.locator("[data-review-evidence] blockquote").allTextContents(),
    findings[0].evidence.map(item => item.quote))
  const passage = conflict.locator("[data-review-evidence]").first().getByRole("button")
  const [historical] = await Promise.all([context.waitForEvent("page", { timeout: 10_000 }), passage.click()])
  await historical.waitForURL(urlOfContract + "?revision=2&clause=" + order[0])
  await historical.close()
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, charged.spentPence)
  assert.deepEqual(requests(), sent)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
