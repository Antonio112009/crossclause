// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractDraftingBrief, changeContractReviewDates, changeContractGoverningLaw, changeContractLetterhead, listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { registerColleague } from "../../browser/invite-colleague.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  const link = (root, name) => root.getByRole("link", { name, exact: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Fixed comparison project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Fixed comparison project" }).waitFor()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic version comparison")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const versions = contract + "/versions"
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const original = readDraft(null)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: original })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Initial terms" })
  assert(snapshot)
  const moved = { ...original, order: ["termination", ...original.order.filter(id => id !== "termination")] }
  const second = await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: moved })
  assert.equal(second.status, "saved")
  const edited = structuredClone(moved)
  edited.clauses.payment.content[0].content[0].text = "Changed payment in revision four."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: edited })).status, "saved")

  await page.goto(versions)
  await link(page, "Compare snapshot Initial terms").click()
  await page.getByRole("heading", { name: "Revision 2 compared with 4" }).waitFor()
  const comparison = page.locator(".snapshot-comparison")
  await comparison.getByText("Changed payment in revision four.", { exact: false }).waitFor()
  const paymentEdit = comparison.locator("details").filter({ has: page.locator("summary", { hasText: /Payment.*Edited/i }) })
  await paymentEdit.locator("del").filter({ hasText: "Client" }).first().waitFor()
  await paymentEdit.locator("ins").filter({ hasText: "four" }).first().waitFor()
  assert.equal(await paymentEdit.locator(".snapshot-text > div").first().locator("ins").count(), 0)
  assert.equal(await paymentEdit.locator(".snapshot-text > div").last().locator("del").count(), 0)
  await comparison.getByLabel("Compare against").selectOption("3")
  await button(comparison, "Compare revisions").click()
  await page.waitForURL(url => url.searchParams.get("compare") === "2" && url.searchParams.get("against") === "3")
  await comparison.getByRole("heading", { name: "Revision 2 compared with 3" }).waitFor()
  const movement = comparison.locator("summary")
  assert.equal(await movement.count(), 1)
  assert.match(await movement.innerText(), /Term and termination.*Moved/)
  assert.equal(await comparison.locator("del, ins").count(), 0)
  assert.equal(await comparison.getByText("Changed payment in revision four.", { exact: false }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 4)
  assert.deepEqual((await readContract(pool, scope, 3)).draft, moved)

  await page.goto(versions + "?compare=4&against=2")
  await comparison.getByRole("heading", { name: "Revision 4 compared with 2", exact: true }).waitFor()
  const earlyWording = paymentEdit.locator(".snapshot-text > div").first()
  const lateWording = paymentEdit.locator(".snapshot-text > div").last()
  await earlyWording.getByRole("heading", { name: /in revision 2$/ }).waitFor()
  await lateWording.getByRole("heading", { name: /in revision 4$/ }).waitFor()
  await earlyWording.locator("del").filter({ hasText: "Client" }).first().waitFor()
  await lateWording.locator("ins").filter({ hasText: "four" }).first().waitFor()

  const before = (await listContractRevisions(pool, scope)).revisions
  await page.goto(versions)
  const named = page.locator(".snapshot-version").filter({ hasText: "Initial terms" })
  await button(named, "Restore Initial terms as a new revision").click()
  await page.waitForURL(contract)
  await page.goto(versions)
  await page.getByText("Restored from revision 2", { exact: true }).waitFor()
  const after = await listContractRevisions(pool, scope)
  assert.equal(after.revisions[0].revision, 5)
  assert.equal(after.revisions[0].restoredFrom, 2)
  assert.equal(after.revisions[0].authorId, scope.actorId)
  assert.deepEqual(after.revisions.slice(1), before)
  assert.deepEqual((await readContract(pool, scope)).draft, original)
  assert.deepEqual((await readContract(pool, scope, 4)).draft, edited)
  assert.equal((await page.request.get(versions + "?compare=2&against=9876")).status(), 404)

  const lawRevision = await changeContractGoverningLaw(pool, scope, {
    requestId: randomUUID(), base: 5, law: { code: "other", customName: "New York" },
  })
  assert.equal(lawRevision.revision, 6)
  assert.equal((await changeContractGoverningLaw(pool, scope, {
    requestId: randomUUID(), base: 6, law: { code: "SC", customName: null },
  })).revision, 7)
  await page.goto(versions + "?compare=5&against=6")
  await comparison.getByRole("heading", { name: "Revision 5 compared with 6", exact: true }).waitFor()
  const law = comparison.getByRole("region", { name: "Governing law changed", exact: true })
  await law.getByText("To be selected", { exact: true }).waitFor()
  await law.getByText("New York · Other legal system", { exact: true }).waitFor()
  assert.equal(await law.getByText("Scotland", { exact: true }).count(), 0)
  await comparison.getByText("The saved text matches.", { exact: true }).waitFor()
  await page.goto(versions + "?compare=5")
  await law.getByText("Scotland", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 7)

  const execution = "2027-01-24"
  const assessment = "2027-01-30"
  const laterAssessment = "2027-02-01"
  for (const [base, date] of [[7, null], [8, assessment], [9, laterAssessment]]) {
    assert.equal((await changeContractReviewDates(pool, scope, {
      requestId: randomUUID(), base, dates: { execution, assessment: date },
    })).revision, base + 1)
  }
  await page.goto(versions + "?compare=8&against=9")
  await comparison.getByRole("heading", { name: "Revision 8 compared with 9", exact: true }).waitFor()
  const dates = comparison.getByRole("region", { name: "Review dates changed", exact: true })
  const datesFor = revision => dates.locator(".snapshot-text > div").filter({ has: page.getByRole("heading", { name: `Revision ${revision}`, exact: true }) })
  await datesFor(8).getByText("To be decided", { exact: true }).waitFor()
  assert.deepEqual(await datesFor(8).locator("time").evaluateAll(items => items.map(item => item.dateTime)), [execution])
  assert.deepEqual(await datesFor(9).locator("time").evaluateAll(items => items.map(item => item.dateTime)), [execution, assessment])
  assert.equal(await dates.locator(`time[datetime="${laterAssessment}"]`).count(), 0)
  await comparison.getByText("The saved text matches.", { exact: true }).waitFor()
  await page.goto(versions + "?compare=7&against=7")
  await comparison.getByRole("heading", { name: "Revision 7 compared with 7", exact: true }).waitFor()
  assert.equal(await dates.count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 10)

  const firstBrief = { ourParty: "Fictional provider", paymentBasis: "Private fees agreed at 17 units" }
  const secondBrief = { ourParty: "Fictional provider", paymentBasis: "Does not apply", paymentCurrency: "Synthetic credits" }
  for (const [base, brief] of [[10, firstBrief], [11, secondBrief], [12, { paymentBasis: "Later private rate" }]]) {
    assert.equal((await changeContractDraftingBrief(pool, scope, { requestId: randomUUID(), base, brief })).revision, base + 1)
  }
  const fixedComparison = versions + "?compare=11&against=12"
  await page.goto(fixedComparison)
  const brief = comparison.getByRole("region", { name: "Drafting brief changed", exact: true })
  const briefFor = revision => brief.locator(".snapshot-text > div").filter({ has: page.getByRole("heading", { name: `Revision ${revision}`, exact: true }) })
  await briefFor(11).getByText(firstBrief.paymentBasis, { exact: true }).waitFor()
  await briefFor(11).getByText("Open", { exact: true }).waitFor()
  await briefFor(12).getByText(secondBrief.paymentBasis, { exact: true }).waitFor()
  await briefFor(12).getByText(secondBrief.paymentCurrency, { exact: true }).waitFor()
  assert.equal(await brief.getByText("Our party", { exact: true }).count(), 0)
  assert.equal(await brief.getByText("Later private rate", { exact: true }).count(), 0)
  await comparison.getByText("The saved text matches.", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 13)

  const reader = await browser.newPage()
  reader.setDefaultTimeout(7500)
  await page.goto(contract.split("/contracts/")[0] + "/people")
  const invitee = { email: "reader@example.test", name: "Comparison Reader", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const readerResult = await reader.goto(fixedComparison)
  assert.equal(readerResult.status(), 200)
  await reader.getByRole("heading", { name: "Revision 11 compared with 12", exact: true }).waitFor()
  assert(!(await readerResult.text()).includes(firstBrief.paymentBasis))
  assert.equal(await reader.getByRole("region", { name: "Drafting brief changed", exact: true }).count(), 0)

  const renamedDraft = structuredClone(original)
  const oldHeading = "Fees and payment"
  const newHeading = "Payment milestones"
  const subsequentHeading = "Invoice review dates"
  renamedDraft.clauses.payment.attrs = { ...renamedDraft.clauses.payment.attrs, title: newHeading }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 13, draft: renamedDraft })).revision, 14)
  const subsequent = structuredClone(renamedDraft)
  subsequent.clauses.payment.attrs.title = subsequentHeading
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 14, draft: subsequent })).revision, 15)

  await page.goto(versions + "?compare=14&against=13")
  await comparison.getByRole("heading", { name: "Revision 14 compared with 13", exact: true }).waitFor()
  await comparison.locator("summary").filter({ hasText: newHeading }).getByText("Heading changed", { exact: false }).waitFor()
  const renamed = comparison.locator("details").filter({ hasText: "Heading changed" })
  const previous = renamed.locator(".snapshot-text > div").filter({ has: page.getByRole("heading", { name: /in revision 13$/ }) })
  const latest = renamed.locator(".snapshot-text > div").filter({ has: page.getByRole("heading", { name: /in revision 14$/ }) })
  assert.equal(await previous.locator("del").textContent(), oldHeading)
  assert.equal(await latest.locator("ins").textContent(), newHeading)
  assert.equal(await previous.locator("p").last().textContent(), await latest.locator("p").last().textContent())
  assert.equal(await renamed.getByText(subsequentHeading, { exact: false }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 15)

  const feeId = randomUUID()
  const removedId = randomUUID()
  const addedId = randomUUID()
  const stableId = randomUUID()
  const variable = (id, name, value) => ({ type: "textVariable", attrs: { id, name, value } })
  const withVariables = (fee, optionalVariable) => {
    const draft = structuredClone(subsequent)
    draft.clauses.payment.content[0].content.push(fee, optionalVariable, variable(stableId, "Stable unit", "GBP"))
    draft.clauses.termination.content[0].content.push(structuredClone(fee))
    return draft
  }
  for (const [base, fee, extra] of [
    [15, variable(feeId, "Trial fee", "GBP 120"), variable(removedId, "Pilot cap", "GBP 125")],
    [16, variable(feeId, "Launch fee", "GBP 160"), variable(addedId, "Delivery date", "30 January")],
    [17, variable(feeId, "Current draft fee", "GBP 999"), variable(addedId, "Delivery date", "15 February")],
  ]) {
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft: withVariables(fee, extra) })).revision, base + 1)
  }

  const variableComparison = versions + "?compare=17&against=16"
  await page.goto(variableComparison)
  const variables = comparison.getByRole("region", { name: "Contract variables changed", exact: true })
  const rows = variables.getByRole("listitem")
  const fee = rows.filter({ hasText: "Launch fee" })
  const feeEarlier = fee.locator(".snapshot-text > div").first()
  const feeLater = fee.locator(".snapshot-text > div").last()
  await feeEarlier.getByRole("heading", { name: "Revision 16", exact: true }).waitFor()
  await feeLater.getByRole("heading", { name: "Revision 17", exact: true }).waitFor()
  await feeEarlier.getByText("Trial fee", { exact: true }).waitFor()
  await feeEarlier.getByText("GBP 120", { exact: true }).waitFor()
  await feeLater.getByText("GBP 160", { exact: true }).waitFor()
  assert.equal(await fee.count(), 1)
  assert.equal(await rows.count(), 3)
  const removed = rows.filter({ hasText: "Pilot cap" })
  const added = rows.filter({ hasText: "Delivery date" })
  await removed.locator(".snapshot-text > div").last().getByText("Not present in this revision", { exact: true }).waitFor()
  await added.locator(".snapshot-text > div").first().getByText("Not present in this revision", { exact: true }).waitFor()
  await added.getByText("30 January", { exact: true }).waitFor()
  assert.doesNotMatch(await variables.innerText(), /Current draft fee|GBP 999|15 February|Stable unit/)

  await reader.setViewportSize({ width: 360, height: 800 })
  await reader.goto(variableComparison)
  const readerVariables = reader.getByRole("region", { name: "Contract variables changed", exact: true })
  await readerVariables.getByText("GBP 160", { exact: true }).waitFor()
  assert.equal(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.goto(versions + "?compare=16&against=16")
  await comparison.getByRole("heading", { name: "Revision 16 compared with 16", exact: true }).waitFor()
  assert.equal(await variables.count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 18)

  const captured = (await readContract(pool, scope)).draft
  await page.goto(versions)
  await page.getByLabel("Snapshot name for revision 18", { exact: true }).fill("Review milestone")
  await button(page, "Save snapshot").click()
  const milestone = page.locator(".snapshot-version").filter({ hasText: "Review milestone" })
  const restore = button(milestone, "Restore Review milestone as a new revision")
  await restore.waitFor()

  const changedStructure = structuredClone(captured)
  const removedClause = changedStructure.order.shift()
  delete changedStructure.clauses[removedClause]
  const addedClause = "clause-" + randomUUID()
  changedStructure.order.push(addedClause)
  changedStructure.clauses[addedClause] = {
    type: "doc", attrs: { title: "Later delivery instructions" },
    content: [{ type: "paragraph", content: [{ type: "text", text: "Only the later revision contains this instruction." }] }],
  }
  const longWording = "A later payment instruction. ".repeat(1_000).trimEnd()
  changedStructure.clauses.payment.content[0].content = [{ type: "text", text: longWording }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 18, draft: changedStructure })).revision, 19)
  await restore.click()
  await milestone.getByRole("alert").getByText("The draft changed before the restore. Reopen version history and review the current revision.", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 19)

  await page.goto(versions + "?compare=18&against=19")
  const summaries = comparison.locator("summary")
  await summaries.filter({ hasText: /Later delivery instructions.*Added/ }).waitFor()
  assert.equal(await summaries.filter({ hasText: "Removed" }).count(), 1)
  assert.equal(await summaries.filter({ hasText: /\bMoved\b/ }).count(), 0)
  const longChange = comparison.locator("details").filter({ has: page.locator("summary", { hasText: "Invoice review dates" }) })
  assert.equal(await longChange.locator("ins, del").count(), 0)
  assert.equal(await longChange.locator(".snapshot-text > div").last().locator("p").textContent(), longWording)
  await longChange.locator(".snapshot-text > div").first().getByText("GBP 999", { exact: false }).waitFor()

  await button(milestone, "Submit for review").click()
  await milestone.getByText("You submitted this revision.", { exact: true }).waitFor()
  const printLink = link(milestone, "Print view for snapshot Review milestone")
  await printLink.click()
  const printable = page.frameLocator('iframe[title="Printable contract"]')
  await printable.getByText("GBP 999", { exact: false }).first().waitFor()
  assert.equal(await printable.getByText("Later delivery instructions", { exact: true }).count(), 0)
  const [word] = await Promise.all([page.waitForEvent("download"), link(page, "Download Word draft").click()])
  assert.equal(word.suggestedFilename(), "crossclause-draft-revision-18.docx")
  const document = execFileSync("unzip", ["-p", await word.path(), "word/document.xml"], { encoding: "utf8" })
  assert.match(document, /GBP 999/)
  assert.doesNotMatch(document, /Later delivery instructions|Only the later revision/)

  await page.goto(versions)
  await restore.click()
  await page.waitForURL(contract)
  assert.equal((await readContract(pool, scope)).revision, 20)
  assert.deepEqual((await readContract(pool, scope)).draft, captured)
  assert.deepEqual((await readContract(pool, scope, 19)).draft, changedStructure)

  for (let base = 20; base < 33; base++) {
    const draft = structuredClone(captured)
    draft.clauses.payment.content[0].content.push({ type: "text", text: "Checkpoint " + base })
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
  }
  await page.goto(versions)
  await link(page, "Older revisions").click()
  await page.waitForURL(url => url.searchParams.get("before") === "4")
  await link(page, "Newest revisions").waitFor()
  const olderRows = page.getByRole("region", { name: "Version history", exact: true }).getByRole("listitem")
  await olderRows.getByText("Revision 3", { exact: true }).waitFor()
  assert.deepEqual(await olderRows.locator("strong").allTextContents(), ["Revision 3", "Revision 2", "Revision 1"])
  await link(page, "Compare revision 2").click()
  await comparison.getByRole("heading", { name: "Revision 2 compared with 33", exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 33)

  const letterheadId = randomUUID()
  const originalLayout = { ...plainLetterhead, name: "Original comparison layout" }
  const revisedLayout = { ...originalLayout, name: "Revised comparison layout", margin: 28 }
  for (const [base, details] of [[0, originalLayout], [1, revisedLayout]]) {
    assert.equal(await saveLetterhead(pool, scope, { id: letterheadId, base, details, requestId: randomUUID() }), "saved")
    assert.equal((await changeContractLetterhead(pool, scope, {
      base: 33 + base, requestId: randomUUID(), selection: { id: letterheadId, version: base + 1 },
    })).revision, 34 + base)
  }
  await page.goto(versions + "?compare=33&against=34")
  const layouts = comparison.getByRole("region", { name: "Client layout changed", exact: true })
  await layouts.getByText("Plain", { exact: true }).waitFor()
  await layouts.getByText("Original comparison layout · Version 1", { exact: true }).waitFor()
  assert.equal(await layouts.getByText(revisedLayout.name, { exact: false }).count(), 0)
  await comparison.getByText("The saved text matches.", { exact: true }).waitFor()
  await page.goto(versions + "?compare=34&against=35")
  await layouts.getByText("Original comparison layout · Version 1", { exact: true }).waitFor()
  await layouts.getByText("Revised comparison layout · Version 2", { exact: true }).waitFor()
  await comparison.getByText("The saved text matches.", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 35)

} finally {
  await Promise.all([browser.close(), pool.end()])
}
