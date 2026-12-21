// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { removeClause, targetTitle } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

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
  content.clauses[acceptance].content[0].content = [
    { type: "text", text: "For <agreed terms> see " },
    { type: "reference", attrs: { target: payment, wording: "agreed fees" } },
    { type: "text", text: " before accepting the work." },
  ]
  content.clauses[acceptance].content.push({ type: "paragraph", content: [
    { type: "text", text: "A second reference to the same destination " },
    { type: "reference", attrs: { target: payment, wording: "invoice amount" } },
  ] })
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
  const brokenRow = rows.filter({ hasText: "unresolved internal reference" })
  const missingRow = rows.filter({ hasText: "Missing starter section" })
  await brokenRow.getByText("Basis and certainty", { exact: true }).click()
  await brokenRow.getByText("Explicit internal references and their destinations in this revision.", { exact: true }).waitFor()
  await brokenRow.getByText("The referenced destination is absent.", { exact: true }).waitFor()
  await brokenRow.getByText("Identify the clause the parties intended to refer to.", { exact: true }).waitFor()
  await missingRow.getByText("Basis and certainty", { exact: true }).click()
  await missingRow.getByText("The saved headings compared with the recorded starter version.", { exact: true }).waitFor()
  await missingRow.getByText("The starter heading is absent from the draft.", { exact: true }).waitFor()
  await missingRow.getByText("Check whether the draft covers the same subject elsewhere.", { exact: true }).waitFor()

  const filter = findings.getByRole("button", { name: "Filter findings", exact: true })
  const severity = findings.getByRole("combobox", { name: "Severity", exact: true })
  const kind = findings.getByRole("combobox", { name: "Finding type", exact: true })
  const responsibility = findings.getByRole("combobox", { name: "Responsibility", exact: true })
  await responsibility.selectOption("unassigned")
  await severity.selectOption("action")
  await filter.click()
  await page.waitForURL(/severity=action&decision=&responsibility=unassigned$/)
  assert.equal(await rows.count(), 1)
  await rows.getByText("Restore the destination or update the reference to the intended clause.", { exact: true }).waitFor()
  const href = await rows.getByRole("link", { name: /Open .*Acceptance in revision 2/ }).getAttribute("href")
  assert.equal(new URL(href, origin).href, `${contract}?revision=2&clause=${acceptance}`)
  const excerpts = findings.getByRole("region", { name: "Referring passages", exact: true })
  const referringPassage = excerpts.getByRole("link", { name: "For <agreed terms> see agreed fees (unresolved reference) before accepting the work." })
  await referringPassage.waitFor()
  const referenceLink = href + "&missingReference=" + payment
  const referenceUrl = new URL(referenceLink, origin).href
  assert.equal(await referringPassage.getAttribute("href"), referenceLink)
  assert.equal(await excerpts.getByRole("link").count(), 1)
  await referringPassage.click()
  await page.waitForURL(referenceUrl)
  const highlightedReference = page.getByTestId("canvas").locator("button.saved-reference-highlight")
  await highlightedReference.waitFor()
  assert.equal(await highlightedReference.getAttribute("data-reference-wording"), "agreed fees")
  const referenceDescription = await highlightedReference.getAttribute("aria-describedby")
  assert(referenceDescription)
  assert.equal(await page.locator(`[id="${referenceDescription}"]`).textContent(),
    "The highlighted reference has no destination in this revision.")
  assert.equal(await page.getByTestId("canvas").locator('button[data-reference-wording="invoice amount"]')
    .evaluate(element => element.classList.contains("saved-reference-highlight")), false)
  assert.equal((await page.request.get(referenceUrl + "&missingReference=" + payment)).status(), 404)
  await page.goto(report + "&severity=action&responsibility=unassigned")
  await referringPassage.waitFor()
  await kind.selectOption("missing-section")
  await filter.click()
  await page.waitForURL(/type=missing-section&severity=action&decision=&responsibility=unassigned$/)
  await findings.getByText("No findings match these filters.", { exact: true }).waitFor()
  assert.equal(await rows.count(), 0)
  const markdownHref = await page.getByRole("link", { name: "Download Markdown report", exact: true }).getAttribute("href")
  const markdown = await (await page.request.get(new URL(markdownHref, origin).href)).text()
  for (const heading of ["unresolved internal reference", "Empty clause", "Missing starter section", "Action required", "Needs review"]) {
    assert(markdown.includes(heading))
  }
  assert(markdown.includes("agreed fees"))
  assert(markdown.includes("Evidence checked · Explicit internal references and their destinations in this revision."))
  assert(markdown.includes("What the check establishes · The starter heading is absent from the draft."))
  assert(markdown.includes("For the reviewer · Check whether the draft covers the same subject elsewhere."))
  assert(!markdown.includes("A second reference to the same destination"))
  assert(!markdown.includes("<agreed terms>"))
  assert(markdown.includes(new URL(href, origin).href))
  assert(markdown.includes(referenceUrl))
  await severity.selectOption("review")
  await filter.click()
  await page.waitForURL(/type=missing-section&severity=review&decision=&responsibility=unassigned$/)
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
  assert.equal(await responsibility.inputValue(), "unassigned")
  const runs = page.getByRole("region", { name: "Saved check runs", exact: true })
  await runs.getByRole("button", { name: "Queue selected checks", exact: true }).click()
  await runs.getByText("queued", { exact: true }).waitFor()
  await Promise.all([
    page.waitForEvent("framenavigated", frame => frame === page.mainFrame() && new URL(frame.url()).searchParams.get("responsibility") === "unassigned"),
    runs.getByRole("button", { name: "Refresh run status", exact: true }).click(),
  ])
  assert.equal(await responsibility.inputValue(), "unassigned")
  assert.equal(await status.inputValue(), "open")
  assert.equal(await rows.count(), 1)
  assert.equal((await page.request.get(report + "&responsibility=unknown")).status(), 404)
  assert.equal((await page.request.get(report + "&responsibility=mine&responsibility=assigned")).status(), 404)

  const marker = "[[  Payment due  ]]"
  const wording = structuredClone(content)
  wording.clauses[acceptance].content.push({ type: "bulletList", content: [{ type: "listItem", content: [
    { type: "paragraph", content: [
      { type: "text", text: "Complete by [[  Payment " },
      { type: "text", text: "due", marks: [{ type: "bold" }] },
      { type: "text", text: "  ]]. Then send [[Invoice reference]]." },
    ] },
    { type: "paragraph", content: [{ type: "text", text: "Repeating [[payment due]] adds no new field." }] },
  ] }] })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: wording })).revision, 3)
  const marked = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Snapshot with drafting markers" })
  assert(marked)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: content })).revision, 4)
  const markerReport = `${contract}/checks?snapshot=${marked.id}&type=unfilled-field`
  await page.goto(markerReport)
  const markerRow = rows.filter({ hasText: "2 unfilled drafting fields" })
  const firstMarker = markerRow.getByRole("link", { name: /Payment due/i })
  const secondMarker = markerRow.getByRole("link", { name: "[[Invoice reference]]", exact: true })
  await firstMarker.waitFor()
  assert.equal(await firstMarker.count(), 1)
  assert.equal(await firstMarker.textContent(), marker)
  const firstMarkerUrl = `${contract}?revision=3&clause=${acceptance}&marker=1`
  const secondMarkerUrl = `${contract}?revision=3&clause=${acceptance}&marker=2`
  for (const [link, url] of [[firstMarker, firstMarkerUrl], [secondMarker, secondMarkerUrl]]) {
    assert.equal(new URL(await link.getAttribute("href"), origin).href, url)
  }
  const markerMarkdownUrl = await page.getByRole("link", { name: "Download Markdown report", exact: true }).getAttribute("href")
  const markerMarkdown = await (await page.request.get(new URL(markerMarkdownUrl, origin).href)).text()
  assert(markerMarkdown.includes(firstMarkerUrl) && markerMarkdown.includes(secondMarkerUrl))
  await firstMarker.click()
  await page.waitForURL(firstMarkerUrl)
  await page.getByText("Unfilled drafting field · Payment due", { exact: true }).waitFor()
  const highlighted = page.getByTestId("canvas").locator(".saved-marker-highlight")
  await highlighted.first().waitFor()
  assert.equal((await highlighted.allTextContents()).join(""), marker)
  assert(await highlighted.first().evaluate(element => Boolean(element.closest("li"))))
  const descriptionId = await highlighted.first().getAttribute("aria-describedby")
  assert(descriptionId)
  assert.equal(await page.locator(`[id="${descriptionId}"]`).textContent(), "Unfilled drafting field · Payment due")
  await page.goto(secondMarkerUrl)
  await highlighted.first().waitFor()
  assert.equal((await highlighted.allTextContents()).join(""), "[[Invoice reference]]")
  assert.equal((await page.request.get(`${contract}?clause=${acceptance}&marker=2`)).status(), 404)
  assert.equal((await page.request.get(secondMarkerUrl + "&marker=1")).status(), 404)

  const reader = await browser.newPage()
  const invitee = { email: "marker-reader@example.test", name: "Marker reader", role: "reader", password }
  await page.goto(project + "/people")
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  assert.equal((await reader.request.get(markerReport)).status(), 404)
  assert.equal((await reader.request.get(markerReport + "&responsibility=unassigned")).status(), 404)
  await reader.goto(firstMarkerUrl)
  await reader.getByTestId("canvas").getByText(/Then send/).waitFor()
  assert.equal(await reader.locator(".saved-marker-highlight").count(), 0)
  assert.equal(await reader.getByText("Unfilled drafting field · Payment due", { exact: true }).count(), 0)
  await reader.goto(referenceUrl)
  await reader.getByTestId("canvas").locator('button[data-reference-wording="agreed fees"]').waitFor()
  assert.equal(await reader.locator(".saved-reference-highlight").count(), 0)
  assert.equal(await reader.getByText("The highlighted reference has no destination in this revision.", { exact: true }).count(), 0)
  assert.equal((await reader.request.get(new URL(markdownHref, origin).href)).status(), 404)

  const repaired = structuredClone(content)
  repaired.clauses[acceptance].content = [{ type: "paragraph", content: [{ type: "text", text: "The updated agreement includes the full fee." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 4, draft: repaired })).revision, 5)
  const repairedSnapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 5, name: "References resolved" })
  assert(repairedSnapshot)
  await page.goto(`${contract}/checks?snapshot=${repairedSnapshot.id}`)
  await findings.waitFor()
  assert.equal(await excerpts.count(), 0)
  await page.goto(report)
  await referringPassage.waitFor()
  assert.equal(await referringPassage.getAttribute("href"), referenceLink)
  await page.goto(referenceUrl.replace("revision=2", "revision=5"))
  await page.getByTestId("canvas").getByText("The updated agreement includes the full fee.", { exact: true }).waitFor()
  assert.equal(await highlightedReference.count(), 0)
  await page.goto(referenceUrl)
  await highlightedReference.waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
