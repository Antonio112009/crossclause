// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { existsSync, writeFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { saveAiPolicy, readAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { modelCatalogue } from "../../../src/server/model-catalogue.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await enrolFirstSession(page, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const home = page.url()
  const scope = { organisationId: home.split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Scoped conversation"))
  assert(await createContract(pool, scope, "Printing agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const clauses = { services: paragraph("Dispatch in five days."), payment: paragraph("Payment on acceptance.") }
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })).status, "saved")
  const [preset, , alternative] = modelCatalogue()
  const policy = {
    enabled: true, provider: "openai", projectIds: [scope.projectId], purposes: ["chat", "drafting"],
    fields: ["question", "clause", "history", "document"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
    routes: { defaultModel: preset.id, overrides: {}, choices: [alternative.id] },
  }
  async function allowClauses(allowed) {
    const { version } = await readAiPolicy(pool, scope)
    assert(await saveAiPolicy(pool, scope, version, { ...policy, fields: allowed ? policy.fields : ["question"] }))
  }
  await allowClauses(true)
  const contract = home + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract)
  await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const button = name => chat.getByRole("button", { name, exact: true })
  const attach = chat.getByRole("button", { name: /^Attach clause 1\b/i })
  page.setDefaultTimeout(10_000)
  await button("Ask a model").click()
  const question = chat.getByRole("textbox", { name: "Your request" })
  const preview = button("Preview request")
  const approve = button("Send to OpenAI")
  const history = chat.getByRole("checkbox", { name: /Include history/ })
  const without = button("Continue without attachments")
  const alert = chat.getByRole("alert")
  async function edit() {
    await button("Tools").click()
    await chat.getByRole("menuitem", { name: "Agent edits", exact: true }).click()
  }
  async function paused(text) {
    assert.equal(await question.inputValue(), text)
    assert.equal(await chat.locator(".chat-clause-context[data-attached]").count(), 0, "the revoked source is still attached")
    assert.equal(await approve.count(), 0)
    assert.equal(await chat.locator("details").count(), 0)
    assert.equal(await history.count(), 0)
    assert(await preview.isDisabled())
  }
  async function checkSpend(expected) {
    const grant = await readAiPolicy(pool, scope)
    assert.equal(grant.spentPence, expected)
    assert.equal(grant.reservedPence, 0)
  }

  // Permission changes after the preview and before dispatch.
  await attach.click()
  await question.fill("What is promised?")
  await history.check()
  await preview.click()
  await approve.waitFor()
  await chat.locator("summary").click()
  assert.match(await chat.locator("details").innerText(), /Dispatch in five days/)
  await allowClauses(false)
  await approve.click()
  await alert.filter({ hasText: /current permissions/ }).waitFor()
  await paused("What is promised?")
  await question.fill("New topic")
  await button("Local assistant").click()
  await button("Ask a model").click()
  await paused("New topic")
  await without.click()
  assert.equal(await alert.count(), 0)
  assert.equal(await approve.count(), 0)
  assert(!await history.isChecked())
  await checkSpend(0)
  await preview.click()
  await approve.click()
  await chat.getByText("Only the new question arrived.", { exact: true }).waitFor()
  await checkSpend(1)

  // The synthetic provider has received the request. Only release its reply
  // after the grant changes, so withholding is independent of network timing.
  await allowClauses(true)
  await attach.click()
  await question.fill("Hold this reply")
  await preview.click()
  await approve.click()
  const gate = process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG
  try {
    const deadline = Date.now() + 10_000
    while (!existsSync(gate + ".holding")) {
      if (Date.now() >= deadline) throw Error("The model request did not arrive")
      await delay(50)
    }
    await allowClauses(false)
  } finally {
    writeFileSync(gate + ".resume", "")
  }
  await alert.filter({ hasText: /cost recorded/ }).waitFor()
  await paused("Hold this reply")
  assert.doesNotMatch(await chat.innerText(), /Private reply about dispatch/)
  await checkSpend(2)

  // Replacing the source is also deliberate. An edit refusal must not
  // resurrect a parked model pin when the ordinary question returns.
  await allowClauses(true)
  await attach.click()
  assert(await preview.isEnabled())
  assert.equal(await alert.count(), 0)
  await button("Pin in this chat").click()
  await edit()
  await attach.click()
  await question.fill("Clarify delivery")
  await preview.click()
  await approve.waitFor()
  await allowClauses(false)
  await approve.click()
  await alert.filter({ hasText: /current permissions/ }).waitFor()
  await paused("Clarify delivery")
  assert.equal(await without.count(), 0)
  await button("Local assistant").click()
  await button("Ask a model").click()
  await paused("Hold this reply")
  await without.waitFor()
  assert.doesNotMatch(await alert.innerText(), /cost recorded/)

  // Without a parked question, reopening the same specialist must not
  // silently convert the interrupted request into a question on its own.
  await without.click()
  await edit()
  await question.fill("Rewrite the deadline")
  await attach.click()
  await preview.click()
  await alert.filter({ hasText: /current permissions/ }).waitFor()
  await button("Local assistant").click()
  await edit()
  await button("Local assistant").click()
  await button("Ask a model").click()
  await paused("Rewrite the deadline")
  await without.waitFor()
  await checkSpend(2)

  // A whole-agreement edit has no clause attachment of its own. Revocation
  // must still invalidate the ordinary question's pin before it returns.
  await without.click()
  await allowClauses(true)
  await attach.click()
  await button("Pin in this chat").click()
  await edit()
  await question.fill("Clarify all deadlines")
  await chat.getByRole("combobox", { name: "What to include" }).selectOption("document")
  await preview.click()
  await approve.waitFor()
  await allowClauses(false)
  await approve.click()
  await alert.filter({ hasText: /current permissions/ }).waitFor()
  await paused("Clarify all deadlines")
  await chat.getByRole("button", { name: /gpt-6.2-sol/ }).click()
  await chat.getByRole("combobox", { name: "Task", exact: true }).selectOption("chat")
  await paused("Rewrite the deadline")
  await without.waitFor()
  await checkSpend(2)

  await without.click()
  await allowClauses(true)
  await edit()
  await question.fill("Check the delivery date")
  const context = chat.getByRole("combobox", { name: "What to include" })
  await context.selectOption("document")
  await history.check()
  const settings = chat.getByRole("button", { name: /gpt-6.2-sol/ })
  await settings.click()
  await chat.getByRole("combobox", { name: "Task", exact: true }).selectOption("drafting")
  await settings.click()
  assert.equal(await question.inputValue(), "Check the delivery date")
  assert.equal(await context.inputValue(), "question")
  assert(!await history.isChecked())
  assert.equal(await approve.count(), 0)
  await checkSpend(2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
