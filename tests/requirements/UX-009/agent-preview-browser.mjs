// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  const origin = process.env.CROSSCLAUSE_URL
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const home = page.url()
  const scope = { organisationId: home.split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Design services"))
  assert(await createContract(pool, scope, "Services Agreement"))
  const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
  const phrase = "The Supplier will provide the final design files soon after approval and deliver them by email."
  const draft = { order: ["services", "payment"], clauses: {
    services: { type: "doc", content: [paragraph(phrase),
      paragraph("The Client will nominate a contact to review the final designs.")] },
    payment: { type: "doc", content: [paragraph("The Client will pay the invoice within 14 days of receipt.")] },
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["chat", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "clause"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }))
  await page.goto(home + "/projects/" + scope.projectId + "/contracts/" + scope.contractId)
  const button = (where, name) => where.getByRole("button", { name, exact: true })
  const open = () => button(page.locator(".document-actions"), "Chat").click()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const paper = page.getByTestId("canvas")
  const cards = chat.locator("[data-agent-edit]")
  const first = cards.first()
  const last = cards.last()
  const highlight = paper.locator(".saved-proposal-highlight[data-agent-mark]")
  const insert = paper.locator("ins.saved-proposal-insertion")
  await open()
  await button(chat, "Agent edits").click()
  await chat.getByRole("textbox", { name: "Your request" }).fill("Clarify how and when the files are delivered.")
  await button(chat, "Preview request").click()
  await chat.getByText(/Request proposed edits for individual review/).waitFor()
  assert.equal(await cards.count(), 0)
  await button(chat, "Send to OpenAI").click()
  await first.getByText("For review").waitFor()
  assert.equal(await cards.count(), 2)
  assert.equal(await first.locator("del").innerText(), "soon after approval")
  assert.equal(await first.locator("ins").innerText(), "within five working days of approval")
  await first.getByText("The current deadline is open to interpretation.", { exact: true }).waitFor()
  await highlight.waitFor()
  assert.equal(await highlight.textContent(), "soon after approval")
  assert.match(await insert.textContent(), /within five working days of approval/)
  assert.equal((await readContract(pool, scope)).revision, 2)
  await page.emulateMedia({ media: "print" })
  assert.equal(await insert.isVisible(), false)
  await page.emulateMedia({ media: "screen" })
  await paper.locator("mark.agent-underline").press("Enter")
  await last.locator('button[aria-pressed="true"]').waitFor()
  assert.equal(await highlight.textContent(), "by email")
  await button(last, "Hide in contract").click()
  assert.equal(await insert.count(), 0)
  await button(first, "Accept").click()
  await button(first, "Cancel").click()
  assert.equal((await readContract(pool, scope)).revision, 2)
  await button(first, "Accept").click()
  await first.getByText(/Your team will see/).waitFor()
  await button(first, "Confirm acceptance").click()
  await first.getByText("Accepted", { exact: true }).waitFor()
  await paper.getByText(/within five working days of approval and deliver them by email/).first().waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)
  await page.setViewportSize({ width: 1024, height: 800 })
  if (!await chat.isVisible()) await open()
  await button(last, "Show in contract").click()
  await chat.waitFor({ state: "hidden" })
  assert.equal(await highlight.textContent(), "by email")
  await highlight.click()
  await button(last, "Reject").click()
  assert(await button(last, "Confirm rejection").isDisabled())
  await last.getByRole("textbox", { name: "Reason for rejection" }).fill("The parties agreed to use email.")
  await button(last, "Confirm rejection").click()
  await last.getByText("Rejected", { exact: true }).waitFor()
  assert.equal(await insert.count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert(await saveAiPolicy(pool, scope, 1, disabledAiPolicy()))
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.reload()
  await open()
  await first.getByText("Applied in revision 3").waitFor()
  await last.getByText("Rejected", { exact: true }).waitFor()
  assert.equal(await button(chat, "Agent edits").count(), 0)
  assert.equal(await button(chat, "Accept").count(), 0)
  assert(await chat.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
  assert.deepEqual(errors, [])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
