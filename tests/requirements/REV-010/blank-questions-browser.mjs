// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { openOrganisationDraftingQuestions } from "../../../src/server/open-drafting-questions.ts"
import { readSnapshotIntegrity } from "../../../src/server/snapshot-integrity.ts"
import { changeOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const scopeQuestion = "What have the parties agreed to deliver?"
const evidenceQuestion = "How will the parties show the work is complete?"
const deadlineQuestion = "What should happen if a deadline is missed?"
const answer = "The supplier listed the synthetic maintenance tasks in a private proposal."
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name", { exact: true }).fill("General questions fixture")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "General questions fixture", exact: true }).waitFor()
  const project = owner.url()
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic untemplated contract")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const questions = owner.locator(".drafting-questions")
  const primary = questions.locator(":scope > .drafting-question")
  const guidance = questions.getByLabel("Guidance level", { exact: true })
  await openPanelTab(owner, "Questions")
  await primary.getByText(scopeQuestion, { exact: true }).waitFor()
  await guidance.selectOption("Thorough")
  await questions.getByText(deadlineQuestion, { exact: true }).waitFor()
  await guidance.selectOption("Essential")
  assert.equal(await questions.getByText(deadlineQuestion, { exact: true }).count(), 0)
  await guidance.selectOption("Silent")
  await primary.getByText(scopeQuestion, { exact: true }).waitFor({ state: "hidden" })
  await button(questions, "Show open questions").click()
  await primary.getByText(scopeQuestion, { exact: true }).waitFor()
  await guidance.selectOption("Balanced")

  await primary.getByText("Record a decision", { exact: true }).click()
  await primary.getByLabel("Answer or reason", { exact: true }).fill(answer)
  await button(primary, "Save answer").click()
  await primary.getByText(evidenceQuestion, { exact: true }).waitFor()
  await owner.reload()
  await openPanelTab(owner, "Questions")
  await questions.getByText("Saved decisions (1)", { exact: true }).click()
  await questions.locator(".clause-note-body").getByText(answer, { exact: true }).waitFor()
  assert.equal(await owner.getByTestId("canvas").getByText(answer, { exact: true }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 1)

  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const contents = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(!contents.includes(answer) && !contents.includes(evidenceQuestion))

  assert.equal(await changeOrganisationIsolation(pool, scope, 1, false), "saved")
  await owner.goto(origin + "/workspace")
  await owner.getByRole("link", { name: "2 open drafting questions", exact: true }).click()
  await owner.getByRole("link", { name: "Synthetic untemplated contract", exact: true }).waitFor()
  await owner.getByText(deadlineQuestion, { exact: true }).waitFor()
  assert.equal(await owner.getByText(answer, { exact: true }).count(), 0)
  assert.equal(await owner.getByText(scopeQuestion, { exact: true }).count(), 0)

  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic question reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  await reader.getByRole("heading", { name: "Synthetic untemplated contract", exact: true, level: 1 }).waitFor()
  assert.equal(await reader.locator(".drafting-questions").count(), 0)

  const customerPrompt = "Who must authorise an increase in scope or price before the extra work starts?"
  const supplierPrompt = "How will you record approval of the revised price and timetable before starting extra work?"
  const roleDecision = "Confirm change approval with the fictional procurement lead."
  const initial = await readContract(pool, scope)
  const [clause] = initial.draft.order
  const heading = "Порядок изменений"
  const renameClause = async title => {
    await owner.goto(contract)
    const outline = owner.getByRole("navigation", { name: "Document outline", exact: true })
    await button(outline, "Rename selected clause").click()
    await outline.getByLabel("Clause title", { exact: true }).fill(title)
    const rename = owner.waitForResponse(item => item.request().method() === "POST" && item.url() === contract)
    await button(outline, "Save title").click()
    assert((await rename).ok())
    await owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
    return readContract(pool, scope)
  }
  const renamed = await renameClause(heading)
  assert.equal(renamed.revision, initial.revision + 1)
  assert.equal(renamed.draft.clauses[clause].attrs.title, heading)
  assert(renamed.draft.clauses[clause].attrs.originalTitle)
  const setBrief = async edit => {
    await owner.goto(contract + "/settings")
    const brief = owner.getByRole("region", { name: "Drafting brief", exact: true })
    await edit(brief)
    await button(brief, "Save drafting brief").click()
    await owner.waitForURL(contract)
    await openPanelTab(owner, "Questions")
    return readContract(pool, scope)
  }
  const setRole = role => setBrief(brief => brief.getByLabel("Our party’s role", { exact: true }).fill(role))
  const pin = ({ revision }, name) => nameContractSnapshot(pool, scope, { id: randomUUID(), revision, name })
  const openRoleQuestions = async () => (await openOrganisationDraftingQuestions(pool, scope))
    .find(draft => draft.contractId === contractId).questions.filter(question => question.roleSpecific).map(question => question.text)

  const customer = await setRole("Customer")
  const earlier = await pin(customer, "Customer terms")
  await primary.getByText(customerPrompt, { exact: true }).waitFor()
  await button(primary, "Go to " + heading).waitFor()
  assert.deepEqual(await openRoleQuestions(), [customerPrompt])
  await primary.getByText("Record a decision", { exact: true }).click()
  await primary.getByLabel("Answer or reason", { exact: true }).fill(roleDecision)
  await button(primary, "Defer").click()
  await questions.getByText("Saved decisions (2)", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, customer.revision)

  const supplier = await setRole("Исполнитель")
  const later = await pin(supplier, "Supplier terms")
  await primary.getByText(supplierPrompt, { exact: true }).waitFor()
  assert.equal(await primary.getByText(customerPrompt, { exact: true }).count(), 0)
  assert.deepEqual(await openRoleQuestions(), [supplierPrompt])
  await questions.getByText("Saved decisions (2)", { exact: true }).click()
  await questions.getByText("Recorded under an earlier drafting role.", { exact: true }).waitFor()
  await questions.getByText(roleDecision, { exact: true }).waitFor()
  const rolePromptsAt = async snapshot => (await readSnapshotIntegrity(pool, scope, snapshot.id)).questionPrompts
    .filter(question => question.roleSpecific).map(({ text, target }) => ({ text, target }))
  assert.deepEqual(await rolePromptsAt(earlier), [{ text: customerPrompt, target: clause }])
  assert.deepEqual(await rolePromptsAt(later), [{ text: supplierPrompt, target: clause }])
  assert.equal(await recordDraftingDecision(pool, scope, { id: randomUUID(), replaces: null,
    question: "customer-change-authorisation", revision: supplier.revision, state: "deferred", body: roleDecision }), "unavailable")

  await reader.reload()
  assert.equal(await reader.getByText(supplierPrompt, { exact: true }).count(), 0)
  assert.equal(await reader.getByText(roleDecision, { exact: true }).count(), 0)
  const supplierDownload = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const supplierCopy = execFileSync("unzip", ["-p", await (await supplierDownload).path(), "word/document.xml"], { encoding: "utf8" })
  assert(!supplierCopy.includes(supplierPrompt) && !supplierCopy.includes(roleDecision) && !supplierCopy.includes("Исполнитель"))

  await setRole("Customer and supplier")
  await primary.getByText(evidenceQuestion, { exact: true }).waitFor()
  assert.deepEqual(await openRoleQuestions(), [])
  await owner.goto(contract + "/decisions?question=customer-change-authorisation")
  await owner.getByText(customerPrompt, { exact: true }).waitFor()
  await owner.getByText(roleDecision, { exact: true }).waitFor()

  const feesHeading = "Стоимость и порядок оплаты"
  const amount = "400 per completed batch"
  const currencyPrompt = "Which currency will the parties use for payment?"
  const basisPrompt = "What amount will the parties pay, or how will they calculate it?"
  const currencyDecision = "Confirm the currency with the fictional finance contact."
  const queuePath = `${origin}/workspace/${organisationId}/questions`
  const openPaymentQuestions = async () => (await openOrganisationDraftingQuestions(pool, scope))
    .find(draft => draft.contractId === contractId)?.questions.filter(question => question.paymentPreparation).map(question => question.text) ?? []
  const paymentPromptsAt = async snapshot => (await readSnapshotIntegrity(pool, scope, snapshot.id)).questionPrompts
    .filter(question => question.paymentPreparation).map(({ text, target }) => ({ text, target }))

  await renameClause(feesHeading)
  const amountOnly = await setBrief(async brief => {
    await brief.getByLabel("When payment is due", { exact: true }).selectOption("other")
    await brief.getByLabel("Payment amounts or basis", { exact: true }).fill(amount)
  })
  const pendingCurrency = await pin(amountOnly, "Payment basis only")
  await primary.getByText(currencyPrompt, { exact: true }).waitFor()
  await button(primary, "Go to " + feesHeading).waitFor()
  assert.deepEqual(await openPaymentQuestions(), [currencyPrompt])
  await owner.goto(queuePath)
  await owner.getByText(currencyPrompt, { exact: true }).waitFor()
  assert.equal(await owner.getByText(amount, { exact: false }).count(), 0)

  await owner.goto(contract)
  await openPanelTab(owner, "Questions")
  await primary.getByText("Record a decision", { exact: true }).click()
  await primary.getByLabel("Answer or reason", { exact: true }).fill(currencyDecision)
  await button(primary, "Defer").click()
  await questions.getByText("Saved decisions (3)", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, amountOnly.revision)

  const completeTerms = await setBrief(brief => brief.getByLabel("Currency", { exact: true }).fill("GBP"))
  const completed = await pin(completeTerms, "Payment details confirmed")
  assert.deepEqual(await openPaymentQuestions(), [])
  assert.deepEqual(await paymentPromptsAt(pendingCurrency), [{ text: currencyPrompt, target: clause }])
  assert.deepEqual(await paymentPromptsAt(completed), [])
  await questions.getByText("Saved decisions (3)", { exact: true }).click()
  await questions.getByText("Recorded under earlier payment details.", { exact: true }).waitFor()
  await questions.getByText(currencyDecision, { exact: true }).waitFor()
  await owner.goto(contract + "/decisions?question=payment-preparation-currency")
  await owner.getByText(currencyPrompt, { exact: true }).waitFor()
  await owner.getByText(currencyDecision, { exact: true }).waitFor()

  await setBrief(brief => brief.getByLabel("Payment amounts or basis", { exact: true }).fill(""))
  await primary.getByText(basisPrompt, { exact: true }).waitFor()
  assert.deepEqual(await openPaymentQuestions(), [basisPrompt])
  await setBrief(brief => brief.getByLabel("Mark Payment amounts or basis as not applicable", { exact: true }).check())
  await primary.getByText(evidenceQuestion, { exact: true }).waitFor()
  assert.deepEqual(await openPaymentQuestions(), [])
  await reader.goto(queuePath)
  assert.equal(await reader.getByText(basisPrompt, { exact: true }).count(), 0)
  assert.equal(await reader.getByText(currencyDecision, { exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
