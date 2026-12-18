// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { removeClause, targetTitle } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Finding filters project")
  await page.getByRole("button", { name: "Create project", exact: true }).click()
  await page.getByRole("heading", { name: "Finding filters project", level: 1, exact: true }).waitFor()
  const project = page.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic finding filters", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const find = (title) => draft.order.find(id => targetTitle(id, draft.clauses) === title)
  const acceptance = find("Acceptance")
  const payment = find("Fees and payment")
  const blank = find("Dependencies")
  assert(acceptance && payment && blank)
  const content = removeClause(draft, payment)
  for (const id of content.order.filter(id => id !== blank)) {
    content.clauses[id].content = [{ type: "paragraph", content: [{ type: "text", text: "Synthetic terms." }] }]
  }
  content.clauses[acceptance].content[0].content.push({ type: "reference", attrs: { target: payment } })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: content })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Structural snapshot" })
  assert(snapshot)
  const contract = `${project}/contracts/${scope.contractId}`
  const report = `${contract}/checks?snapshot=${snapshot.id}`
  await page.goto(report)
  const findings = page.getByRole("region", { name: "Findings", exact: true })
  const rows = findings.getByRole("listitem")
  await rows.filter({ hasText: "unresolved internal reference" }).getByText("Action required", { exact: true }).waitFor()
  assert.equal(await rows.count(), 3)
  await rows.filter({ hasText: "Empty clause" }).getByText("Needs review", { exact: true }).waitFor()
  await rows.filter({ hasText: "Missing starter section" }).getByText("Needs review", { exact: true }).waitFor()
  const filter = findings.getByRole("button", { name: "Filter findings", exact: true })
  const severity = findings.getByRole("combobox", { name: "Severity", exact: true })
  const kind = findings.getByRole("combobox", { name: "Finding type", exact: true })
  await severity.selectOption("action")
  await filter.click()
  await page.waitForURL(/severity=action&decision=$/)
  assert.equal(await rows.count(), 1)
  await rows.getByText("Restore the destination or update the reference to the intended clause.", { exact: true }).waitFor()
  const href = await rows.getByRole("link", { name: /Open .*Acceptance in revision 2/ }).getAttribute("href")
  assert.equal(new URL(href, origin).href, `${contract}?revision=2&clause=${acceptance}`)
  await kind.selectOption("missing-section")
  await filter.click()
  await page.waitForURL(/type=missing-section&severity=action&decision=$/)
  await findings.getByText("No findings match these filters.", { exact: true }).waitFor()
  assert.equal(await rows.count(), 0)
  const markdownHref = await page.getByRole("link", { name: "Download Markdown report", exact: true }).getAttribute("href")
  const markdown = await (await page.request.get(new URL(markdownHref, origin).href)).text()
  for (const heading of ["unresolved internal reference", "Empty clause", "Missing starter section", "Action required", "Needs review"]) {
    assert(markdown.includes(heading))
  }
  await severity.selectOption("review")
  await filter.click()
  await page.waitForURL(/type=missing-section&severity=review&decision=$/)
  await rows.getByText("Fees and payment", { exact: true }).waitFor()
  assert.equal(await rows.count(), 1)
  const status = findings.getByRole("combobox", { name: "Decision status", exact: true })
  const save = async (control, outcome, reason) => {
    await rows.getByText(control, { exact: true }).click()
    await rows.getByRole("combobox", { name: "Decision", exact: true }).selectOption(outcome)
    await rows.getByLabel("Reason for this decision").fill(reason)
    await rows.getByRole("button", { name: "Save decision" }).click()
  }
  await save("Record decision", "risk-accepted", "Fixture accepts the missing section.")
  await rows.getByText("Fixture accepts the missing section.", { exact: true }).waitFor()
  await status.selectOption("open")
  await filter.click()
  await page.waitForURL(url => url.searchParams.get("decision") === "open")
  await findings.getByText("No findings match these filters.", { exact: true }).waitFor()
  await status.selectOption("risk-accepted")
  await filter.click()
  await page.waitForURL(url => url.searchParams.get("decision") === "risk-accepted")
  await rows.getByText("Fees and payment", { exact: true }).waitFor()
  await save("Change decision", "reopened", "Fixture has a new payment question.")
  await findings.getByText("No findings match these filters.", { exact: true }).waitFor()
  await status.selectOption("open")
  await filter.click()
  await page.waitForURL(url => url.searchParams.get("decision") === "open")
  await rows.getByText("Fixture has a new payment question.", { exact: true }).waitFor()
  assert.equal((await page.request.get(report + "&decision=anything")).status(), 404)
  assert.equal((await page.request.get(report + "&type=anything")).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
