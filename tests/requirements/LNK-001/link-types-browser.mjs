// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Typed links project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Typed links project", exact: true }).waitFor()
  const project = page.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic typed links", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const source = draft.order[0]
  const target = draft.order[4]
  const other = draft.order[1]
  const missing = `clause-${randomUUID()}`
  draft.clauses[other].attrs.title = "Fixture heading"
  draft.clauses[draft.order[2]].attrs.title = "Fixture heading"
  draft.clauses[target].content = [{ type: "paragraph", content: [
    { type: "reference", attrs: { target: source } },
  ] }]
  draft.clauses[other].content = [{ type: "paragraph", content: [
    { type: "reference", attrs: { target: missing, relationship: "precedence" } },
  ] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const href = `${project}/contracts/${scope.contractId}`
  await page.goto(href)
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const first = outline.getByRole("button", { name: /Engagement and main agreement$/ })
  await first.click()
  const picker = page.getByRole("dialog", { name: "Insert clause reference", exact: true })
  async function insert(type) {
    await button(page, "Insert clause reference").click()
    await picker.getByText("Use clause numbers to distinguish clauses with the same heading.", { exact: true }).waitFor()
    const ambiguous = picker.getByRole("option", { name: /Fixture heading$/ })
    assert.deepEqual(await ambiguous.allTextContents(), ["2. Fixture heading", "3. Fixture heading"])
    await picker.getByLabel("Destination clause", { exact: true }).selectOption(target)
    await picker.getByLabel("Link type", { exact: true }).selectOption(type)
    await button(picker, "Insert reference").click()
    await picker.waitFor({ state: "hidden" })
  }
  await insert("exception")
  await first.click()
  await insert("obligation")
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.reload()
  await first.click()
  const outgoing = page.locator(`button.reference-card[data-target="${target}"]`)
  await outgoing.getByText(/Exception.*Obligation dependency|Obligation dependency.*Exception/).waitFor()
  const saved = await readContract(pool, scope)
  const links = saved.draft.clauses[source].content[0].content
    .filter(node => node.type === "reference").map(node => node.attrs.relationship).sort()
  assert.deepEqual(links, ["exception", "obligation"])
  assert.deepEqual(saved.draft.order, draft.order)

  await outgoing.click()
  const inspector = page.getByRole("complementary", { name: "Reference inspector", exact: true })
  await inspector.getByText("Affected clauses (1)", { exact: true }).click()
  const incoming = inspector.locator(`button[data-impact-target="${source}"]`)
  await incoming.getByText(/Exception.*Obligation dependency|Obligation dependency.*Exception/).waitFor()
  await incoming.click()
  await inspector.getByRole("heading", { name: "Engagement and main agreement", exact: true }).waitFor()
  assert.equal(await outline.getByRole("button", { name: /Engagement and main agreement$/ }).getAttribute("aria-current"), "location")
  await inspector.locator(".passage").getByRole("button", { name: "Clause 5", exact: true }).first().click()
  assert.equal(await inspector.getByRole("button", { name: "Back", exact: true }).count(), 0)
  await inspector.locator(".passage").getByRole("button", { name: "Clause 1", exact: true }).waitFor()

  const canvas = page.getByTestId("canvas")
  const edit = page.getByRole("dialog", { name: "Edit this reference", exact: true })
  const obligation = canvas.locator(`[data-reference="${target}"][data-reference-relationship="obligation"]`)
  await obligation.focus()
  await page.keyboard.press("Enter")
  await button(inspector, "Edit this reference").click()
  assert.equal(await edit.getByLabel("Destination clause", { exact: true }).inputValue(), target)
  assert.equal(await edit.getByLabel("Link type", { exact: true }).inputValue(), "obligation")
  await edit.getByLabel("Destination clause", { exact: true }).selectOption(draft.order[2])
  await edit.getByLabel("Link type", { exact: true }).selectOption("definition")
  await edit.getByLabel("Link wording", { exact: true }).fill("Inspection milestone")
  await button(edit, "Save reference").click()
  const renamed = button(canvas, "Inspection milestone")
  await renamed.waitFor()
  assert.equal(await renamed.getAttribute("data-reference"), draft.order[2])
  assert.equal(await renamed.getAttribute("data-reference-relationship"), "definition")
  assert.equal(await canvas.locator(`[data-reference="${target}"][data-reference-relationship="exception"]`).count(), 1)

  await renamed.click()
  await button(inspector, "Edit this reference").click()
  await button(edit, "Remove link").click()
  await renamed.waitFor({ state: "hidden" })
  await canvas.locator(`[data-clause="${source}"] p`, { hasText: "Inspection milestone" }).waitFor()
  await button(page, "Undo").click()
  await renamed.waitFor()

  const broken = canvas.locator(`[data-reference="${missing}"]`)
  await broken.click()
  await inspector.getByText("The linked clause was removed.", { exact: true }).waitFor()
  await button(inspector, "Edit this reference").click()
  assert.equal(await edit.getByLabel("Destination clause", { exact: true }).inputValue(), "")
  assert.equal(await edit.getByLabel("Link type", { exact: true }).inputValue(), "precedence")
  await edit.getByLabel("Destination clause", { exact: true }).selectOption(target)
  await button(edit, "Save reference").click()
  await broken.waitFor({ state: "hidden" })
  await canvas.locator(`[data-clause="${other}"] [data-reference="${target}"][data-reference-relationship="precedence"]`).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.reload()
  await renamed.waitFor()
  assert.equal(await broken.count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
