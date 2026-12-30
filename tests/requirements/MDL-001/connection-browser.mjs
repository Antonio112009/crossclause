// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, changeContractDraftingBrief } from "../../../src/server/contracts.ts"
import { readAiPolicy } from "../../../src/server/ai-policy.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } })
  const page = await context.newPage()
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = page.url()
  const scope = { organisationId: organisation.split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Design services"))
  assert(await createContract(pool, scope, "Services Agreement", { id: "sow", version: 1 }))
  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 1, brief: { agreedTerms: "Private position" },
  })).status, "saved")
  const target = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const settings = organisation + "/ai"
  const button = (screen, name) => screen.getByRole("button", { name, exact: true })
  const grant = async screen => {
    await screen.locator('[name="projectIds"]').check()
    for (const purpose of ["chat", "review"]) await screen.locator('[name="purposes"][value="' + purpose + '"]').check()
    await screen.locator('[name="fields"][value="clause"]').check()
    await screen.locator('[name="retentionDays"]').fill("30")
    await screen.locator('[name="monthlyPounds"]').fill("10.00")
    await screen.locator('[name="runPounds"]').fill("0.50")
    await button(screen, "Save permissions").click()
  }
  await page.goto(settings)
  await page.getByText("AI access is off", { exact: true }).waitFor()
  assert(!(await page.content()).includes("synthetic-model-key"))
  await button(page, "Check model access").click()
  await page.getByText(/Access confirmed/).last().waitFor()
  assert.equal((await readAiPolicy(pool, scope)).version, 0)
  const stale = await page.context().newPage()
  await stale.goto(settings)
  await grant(page)
  await page.getByText("AI access is on", { exact: true }).waitFor()
  await grant(stale)
  await stale.getByRole("alert").first().waitFor()
  assert.equal((await readAiPolicy(pool, scope)).version, 1)
  await stale.goto(settings)
  await page.goto(target)
  await button(page.locator(".document-actions"), "Chat").click()
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  await button(chat, "Ask OpenAI").click()
  await chat.getByText("gpt-6.2-sol", { exact: true }).waitFor()
  const selection = chat.getByRole("combobox")
  assert.equal(await selection.last().inputValue(), "question")
  assert.equal(await selection.last().locator('option[value="document"]').count(), 0)
  await selection.first().selectOption("review")
  await selection.last().selectOption("clause")
  await chat.getByRole("textbox").fill("Check these terms")
  await button(chat, "Preview request").click()
  await button(chat, "Send to OpenAI").waitFor()
  assert.equal((await readAiPolicy(pool, scope)).reservedPence, 0)
  await chat.locator("summary").click()
  assert(!(await chat.innerText()).includes("Private position"))
  await chat.getByRole("textbox").fill("Different question")
  assert.equal(await button(chat, "Send to OpenAI").count(), 0)
  await chat.getByRole("textbox").fill("Check these terms")
  await button(chat, "Preview request").click()
  await button(chat, "Send to OpenAI").click()
  await chat.getByText("Synthetic review <b>only</b>", { exact: true }).waitFor()
  assert.equal(await chat.locator("b").count(), 0)
  assert((await readAiPolicy(pool, scope)).spentPence > 0)
  await button(chat, "Preview request").click()
  await button(chat, "Send to OpenAI").waitFor()
  await button(stale, "Revoke access").click()
  await stale.getByText("AI access is off", { exact: true }).waitFor()
  await button(chat, "Send to OpenAI").click()
  await chat.getByRole("alert").filter({ hasText: /current permissions/ }).waitFor()
  const revoked = await readAiPolicy(pool, scope)
  assert.equal(revoked.version, 2)
  assert.equal(revoked.reservedPence, 0)
  assert.equal(revoked.spentPence, 1)
  await page.reload()
  await button(page.locator(".document-actions"), "Chat").click()
  await chat.getByRole("textbox").waitFor()
  assert.equal(await button(chat, "Ask OpenAI").count(), 0)
  assert.equal(await chat.getByRole("listitem").count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
