// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { DeletedTextRun, Document, InsertedTextRun, Packer, Paragraph } from "docx"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseLanguage } from "../../browser/account-menu.mjs"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { terms, returned } from "../NEG-002/advice.mjs"
import { journal, findings } from "./negotiation-fixture.mjs"

const requests = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const order = ["payment", "services", "termination"]

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const blocked = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    blocked.push("external browser request")
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  page.on("dialog", dialog => dialog.accept())
  const field = name => page.locator("[data-neg-" + name + "]")
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  const home = page.url()
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Studio"))
  assert(await createContract(pool, scope, "Services agreement"))
  const href = page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const later = "Our internal draft now caps liability at double the fees."
  for (const base of [1, 2]) {
    const clauses = Object.fromEntries(order.map((id, i) => [id, {
      type: "doc", attrs: { title: ["Payment", "Liability", "Termination"][i] },
      content: [{ type: "paragraph", content: [{ type: "text", text: base === 2 && i === 1 ? later : terms[i] }] }],
    }]))
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft: { order, clauses } })).revision, base + 1)
  }

  // Local PDF comparison works with no AI grant. A partial return must not delete the other clauses.
  const print = await context.newPage()
  await print.setContent("<p>" + returned + "</p>")
  const pdf = await print.pdf()
  await print.close()
  await page.goto(href)
  await openPanelTab(page, "Checks")
  await field("open").click()
  await page.waitForURL(href + "/negotiation")
  await field("file").setInputFiles({ name: "returned.pdf", mimeType: "application/pdf", buffer: pdf })
  await page.locator("[data-neg-warning=layout]").waitFor()
  assert.equal(await field("text").inputValue(), returned)
  await field("mode").selectOption("extract")
  assert(await field("compare").isDisabled())
  await field("target").selectOption("1")
  await field("compare").click()
  await field("change").waitFor()
  assert.equal(await field("change").count(), 1)
  assert.equal(await field("preview").count(), 0)
  await field("position").selectOption("accept")
  await field("reply").click()
  assert.match(await field("draft").inputValue(), /Clause 1 in our draft/)
  await field("edit").click()
  await field("position").selectOption("decline")
  assert(await field("reply").isDisabled())
  await field("reopen").click()
  await field("stale").waitFor()
  assert(await field("copy").isDisabled())
  assert.equal(requests().length, 0)

  await page.goto(home)
  await chooseLanguage(page, "ru")
  await page.getByRole("heading", { name: "Организации", level: 1, exact: true }).waitFor()
  assert(await saveAiPolicy(pool, scope, 0, { enabled: true, provider: "openai", purposes: ["review", "drafting"],
    fields: ["question", "document"], projectIds: [scope.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }))
  await page.goto(href + "/negotiation")
  const round = "Вторая редакция от клиента"
  const author = "Private Word Author"
  const tracking = { author, date: "2026-05-15T09:00:00Z" }
  const word = await Packer.toBuffer(new Document({ sections: [{ children: [
    new Paragraph("1. Payment"),
    new Paragraph({ children: [new DeletedTextRun({ id: 1, ...tracking, text: terms[0] }),
      new InsertedTextRun({ id: 2, ...tracking, text: returned })] }),
    new Paragraph("3. Termination"), new Paragraph(terms[2]),
  ] }] }))
  await field("sent").fill("2")
  await field("load").click()
  await page.locator('a[href$="?revision=2"]').waitFor()
  await field("round").fill(round)
  await field("file").setInputFiles({ name: "sensitive.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: word })
  await page.locator("[data-neg-warning=tracked]").waitFor()
  assert.equal(await field("text").inputValue(), ["1. Payment", returned, "3. Termination", terms[2]].join("\n"))
  await field("compare").click()
  const payment = page.locator("[data-neg-change=replace]")
  const cap = page.locator("[data-neg-change=omit]")
  await cap.locator("[data-neg-conflict]").waitFor()
  assert((await cap.innerText()).includes(later))
  assert.equal(await field("change").count(), 2)
  await field("preview").click()
  await field("request").waitFor()
  await field("role").selectOption("client")
  assert.equal(await field("confirm").count(), 0)
  await field("role").selectOption("supplier")
  await field("preview").click()
  const preview = field("request")
  await preview.locator("summary").click()
  const [instructions, input] = await preview.locator("pre").allTextContents()
  assert.deepEqual(JSON.parse(input).clauses.map(item => item.text), terms)
  assert.equal(JSON.parse(input).changes[0].incoming, returned)
  for (const secret of [later, round, author, "sensitive.docx", scope.projectId]) assert(!input.includes(secret))
  assert.equal(requests().length, 0)
  await preview.locator("summary").click()
  await field("confirm").click()
  await payment.locator("[data-neg-analysis]").waitFor()
  assert.equal(requests().length, 1)
  assert.equal(requests()[0].instructions, instructions)
  assert.equal(requests()[0].input, input)
  assert((await payment.innerText()).includes(findings[0].ourRisk))
  assert((await cap.innerText()).includes(findings[1].theirRisk))
  await payment.locator("[data-neg-position]").selectOption("counter")
  assert.equal(await field("counter").inputValue(), findings[0].counter)
  await cap.locator("[data-neg-position]").selectOption("clarify")
  await page.evaluate(() => window.scrollTo(0, 0))
  await field("share").click()
  await field("save").click()
  await field("saved").waitFor()
  assert.equal((await readClauseProposals(pool, scope, { clause: order[0] })).entries.length, 1)
  assert.equal((await readContract(pool, scope)).revision, 3)
  await field("reply").click()
  const draft = field("draft")
  const letter = await draft.inputValue()
  for (const visible of [findings[0].replyReason, findings[0].counter, findings[1].question]) assert(letter.includes(visible))
  for (const hidden of [author, later, round, ...findings.flatMap(f => [f.ourRisk, f.theirRisk, f.rationale])]) assert(!letter.includes(hidden))
  assert(letter.includes("Possible removal of clause 2 from our draft · Liability"))
  await draft.fill(letter + "\nStudio")
  await field("edit").click()
  await field("reply").click()
  assert.equal(await draft.inputValue(), letter + "\nStudio")
  await field("edit").click()
  await payment.locator("[data-neg-position]").selectOption("decline")
  await field("reopen").click()
  await field("stale").waitFor()
  assert(await field("copy").isDisabled())
  await field("edit").click()
  await field("reply").click()
  assert(!(await draft.inputValue()).includes(findings[0].counter))
  assert(await field("copy").isEnabled())
  await page.setViewportSize({ width: 880, height: 970 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  assert(!(await page.locator("main").innerText()).includes("negotiation."))
  assert.equal(requests().length, 1)
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
