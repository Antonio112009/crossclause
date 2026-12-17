// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  const button = name => page.getByRole("button", { name, exact: true })
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const canvas = page.getByTestId("canvas")
  const snapshot = () => canvas.evaluate(element => {
    const { from, to } = element.querySelector(".tiptap").editor.state.selection
    return { from, to, top: element.scrollTop }
  })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Reference impact project")
  await button("Create project").click()
  await page.getByRole("heading", { name: "Reference impact project", exact: true }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic reference impact agreement")
  await button("Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const url = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(url).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: readDraft(null) })).status, "saved")
  await page.reload()
  await outline.getByRole("button", { name: /Definitions$/ }).click()
  const start = await snapshot()
  await inspector.getByText("Affected clauses (2)", { exact: true }).click()
  const direct = inspector.getByRole("button", { name: /Delivery and acceptance.*Direct reference/ })
  const indirect = inspector.getByRole("button", { name: /Fees and payment.*Via Delivery and acceptance/ })
  await direct.waitFor()
  await indirect.click()
  await inspector.getByRole("heading", { name: "Fees and payment", exact: true }).waitFor()
  assert.deepEqual(await snapshot(), start)
  await button("Close inspector").click()
  await inspector.getByRole("heading", { name: "Definitions", exact: true }).waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-impact-target") === "payment")
  assert.deepEqual(await snapshot(), start)

  await outline.getByRole("button", { name: /Delivery and acceptance$/ }).click()
  await inspector.getByText("Affected clauses (1)", { exact: true }).waitFor()
  await inspector.getByRole("button", { name: /Fees and payment.*Direct reference/ }).waitFor()
  await outline.getByRole("button", { name: /Definitions$/ }).click()
  const beforeRemoval = await snapshot()
  const removal = page.getByRole("dialog", { name: "Review links before removing a clause", exact: true })
  const remove = removal.getByRole("button", { name: "Remove clause", exact: true })
  const cancel = removal.getByRole("button", { name: "Cancel", exact: true })
  await button("Remove selected clause").click()
  await removal.getByRole("listitem").filter({ hasText: /Delivery and acceptance.*Direct reference will remain unresolved/ }).waitFor()
  await removal.getByRole("listitem").filter({ hasText: /Fees and payment.*Via Delivery and acceptance/ }).waitFor()
  await cancel.click()
  await removal.waitFor({ state: "hidden" })
  assert.deepEqual(await snapshot(), beforeRemoval)
  assert.equal(await canvas.getByRole("button", { name: "Unresolved reference", exact: true }).count(), 0)

  await button("Remove selected clause").click()
  await canvas.locator('.tiptap').evaluate(element => {
    const { editor } = element
    editor.commands.insertContentAt(editor.state.selection.from, "Concurrent wording ")
  })
  await remove.click()
  await removal.getByRole("alert").getByText(/The draft changed/).waitFor()
  assert.equal(await remove.isEnabled(), false)
  await cancel.click()
  await button("Remove selected clause").click()
  await remove.click()
  await canvas.getByRole("button", { name: "Unresolved reference", exact: true }).click()
  await inspector.getByText("The linked clause was removed.", { exact: true }).waitFor()
  assert.equal(await inspector.locator(".clause-impact").count(), 0)
  await button("Close inspector").click()
  await button("Undo").click()
  await outline.getByRole("button", { name: /Definitions$/ }).waitFor()
  assert.equal(await canvas.getByRole("button", { name: "Unresolved reference", exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
