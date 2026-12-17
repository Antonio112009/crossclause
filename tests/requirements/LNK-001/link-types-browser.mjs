// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { createContract, readContract } from "../../../src/server/contracts.ts"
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
  const href = `${project}/contracts/${scope.contractId}`
  await page.goto(href)
  const outline = page.getByRole("navigation", { name: "Document outline", exact: true })
  const first = outline.getByRole("button", { name: /Engagement and main agreement$/ })
  await first.click()
  const picker = page.getByRole("dialog", { name: "Insert clause reference", exact: true })
  async function insert(type) {
    await button(page, "Insert clause reference").click()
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
} finally {
  await Promise.all([browser.close(), pool.end()])
}
