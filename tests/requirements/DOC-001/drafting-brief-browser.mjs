// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractDraftingBrief, createContract, duplicateContractSnapshot, readContract, readContractUpdate, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot, restoreContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name", { exact: true }).fill("Synthetic brief project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Synthetic brief project", exact: true }).waitFor()
  const project = owner.url()
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic blank agreement")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const original = await readContract(pool, scope)
  assert.equal(original.revision, 1)
  assert.equal(original.draft.order.length, 1)
  assert.deepEqual(original.draft.clauses[original.draft.order[0]].content, [{ type: "paragraph" }])
  assert.deepEqual(original.draftingBrief, {})
  assert.equal(original.governingLaw, null)
  const partyName = "Synthetic South party"
  const linkedClient = await createOrganisationClient(pool, scope, randomUUID(), partyName)
  const unrelatedClient = await createOrganisationClient(pool, scope, randomUUID(), "Client outside this project")
  assert(linkedClient && unrelatedClient)
  assert(await linkProjectClient(pool, scope, linkedClient.id))
  await owner.goto(contract + "/settings")
  const fields = owner.getByRole("region", { name: "Drafting brief", exact: true })
  const checklist = owner.getByRole("region", { name: "Preparation checklist", exact: true })
  const preparation = [
    ["Payment amounts or basis", "paymentBasis", "Synthetic fee of GBP 2,000 for delivery"],
    ["When payment is due", "paymentTiming", "after-acceptance"],
    ["Currency", "paymentCurrency", "GBP"],
    ["Key commercial dates or triggers", "commercialDates", "Within 15 days of synthetic acceptance"],
    ["Agreed terms", "agreedTerms", "Private synthetic six-month renewal arrangement"],
  ]
  assert.equal(await checklist.getByText("Open in this revision", { exact: true }).count(), preparation.length)
  const commercial = Object.fromEntries(preparation.map(([, field, value]) => [field, value]))
  for (const [label, field, value] of preparation) {
    const control = checklist.getByLabel(label, { exact: true })
    if (field === "paymentTiming") await control.selectOption(value)
    else await control.fill(value)
  }
  const brief = {
    ourParty: "Synthetic North party", otherParty: partyName, ourRole: "Synthetic supplier role",
    transactionType: "Synthetic maintenance services", documentLanguage: "English (UK)", ...commercial,
  }
  await fields.getByLabel("Our party", { exact: true }).fill(brief.ourParty)
  const chooser = fields.getByLabel("Copy a linked client name", { exact: true })
  assert.deepEqual(await chooser.getByRole("option").allTextContents(), ["Choose a client name", partyName])
  await chooser.selectOption({ label: partyName })
  const otherParty = fields.getByLabel("Other party", { exact: true })
  assert.equal(await otherParty.inputValue(), partyName)
  assert.equal((await readContract(pool, scope)).revision, 1)
  await otherParty.fill("A manually edited client name")
  assert.equal(await otherParty.inputValue(), "A manually edited client name")
  await chooser.selectOption({ label: partyName })
  assert.equal(await otherParty.inputValue(), partyName)
  await fields.getByLabel("Our party’s role", { exact: true }).fill(brief.ourRole)
  await fields.getByLabel("Transaction type", { exact: true }).fill(brief.transactionType)
  await fields.getByLabel("Document language", { exact: true }).fill(brief.documentLanguage)
  assert.equal(await fields.getByLabel("Dispute forum or process", { exact: true }).inputValue(), "")
  await button(fields, "Save drafting brief").click()
  await owner.waitForURL(contract)
  await owner.getByText(/Our role · Synthetic supplier role/).waitFor()
  const confirmed = await readContract(pool, scope)
  assert.equal(confirmed.revision, 2)
  assert.deepEqual(confirmed.draft, original.draft)
  assert.deepEqual(confirmed.draftingBrief, brief)
  assert.equal(confirmed.governingLaw, null)
  await owner.goto(contract + "/settings")
  assert.equal(await checklist.getByText("Recorded in this revision", { exact: true }).count(), preparation.length)
  for (const [label, , value] of preparation) {
    assert.equal(await checklist.getByLabel(label, { exact: true }).inputValue(), value)
  }
  await owner.goto(contract)
  assert.equal((await changeContractDraftingBrief(pool, scope, { requestId: randomUUID(), base: 2, brief })).revision, 2)
  const named = await nameContractSnapshot(pool, scope, { id: randomUUID(), name: "Prepared scope", revision: 2 })
  assert(named)

  const amended = { ...brief, ourRole: "Synthetic customer role", disputeForum: "Synthetic mediation first" }
  const request = { requestId: randomUUID(), base: 2, brief: amended }
  const saved = await changeContractDraftingBrief(pool, scope, request)
  assert.equal(saved.revision, 3)
  assert.deepEqual(await changeContractDraftingBrief(pool, scope, request), saved)
  assert.equal((await changeContractDraftingBrief(pool, scope, { ...request, requestId: randomUUID() })).status, "conflict")
  const live = (await readContractUpdate(pool, scope, 2)).update
  assert.equal(live.briefRole, amended.ourRole)
  assert.equal(Object.hasOwn(live, "draftingBrief"), false)
  await owner.getByText(/Our role · Synthetic customer role/).waitFor()
  await owner.goto(contract + "?revision=2")
  await owner.getByText(/Our role · Synthetic supplier role/).waitFor()

  const restore = await restoreContractSnapshot(pool, scope, named.id, { base: 3, requestId: randomUUID() })
  assert.equal(restore.revision, 4)
  assert.deepEqual((await readContract(pool, scope)).draftingBrief, brief)
  assert.deepEqual((await readContract(pool, scope, 3)).draftingBrief, amended)
  const copyId = randomUUID()
  assert(await duplicateContractSnapshot(pool, scope, { snapshotId: named.id, copyId, title: "Synthetic new transaction" }))
  assert.deepEqual((await readContract(pool, { ...scope, contractId: copyId })).draftingBrief, {})
  const next = structuredClone(original.draft)
  next.clauses[next.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "The synthetic wording remains editable." }] }]
  assert.equal((await saveContract(pool, scope, { base: 4, requestId: randomUUID(), draft: next })).revision, 5)
  assert.deepEqual((await readContract(pool, scope)).draftingBrief, brief)
  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const word = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(!word.includes(brief.ourParty) && !word.includes(brief.otherParty) && !word.includes(brief.ourRole) && !word.includes(brief.agreedTerms))
  assert(!word.includes(brief.paymentTiming))

  assert.equal((await changeContractDraftingBrief(pool, scope, { requestId: randomUUID(), base: 5,
    brief: { ...brief, notApplicable: ["commercialDates"] } })).status, "unavailable")
  await owner.goto(contract + "/settings")
  const mark = checklist.getByRole("checkbox", { name: "Mark Key commercial dates or triggers as not applicable", exact: true })
  const dates = checklist.getByLabel("Key commercial dates or triggers", { exact: true })
  await mark.check()
  assert(await dates.isDisabled())
  await button(fields, "Save drafting brief").click()
  await owner.waitForURL(contract)
  const marked = await readContract(pool, scope)
  assert.equal(marked.revision, 6)
  assert.deepEqual(marked.draft, next)
  assert.deepEqual(marked.draftingBrief.notApplicable, ["commercialDates"])
  assert.equal(marked.draftingBrief.commercialDates, undefined)
  assert.equal((await readContract(pool, scope, 5)).draftingBrief.commercialDates, brief.commercialDates)
  await owner.goto(contract + "/versions?compare=5&against=6")
  const changedBrief = owner.getByRole("region", { name: "Drafting brief changed", exact: true })
  await changedBrief.getByText("Not applicable", { exact: true }).waitFor()
  await changedBrief.getByText(brief.commercialDates, { exact: true }).waitFor()

  await owner.goto(contract + "/settings")
  await checklist.getByText("Not applicable in this revision", { exact: true }).waitFor()
  assert(await mark.isChecked())
  await mark.uncheck()
  assert.equal(await dates.inputValue(), "")
  assert(await dates.isEditable())
  await button(fields, "Save drafting brief").click()
  await owner.waitForURL(contract)
  const reopened = await readContract(pool, scope)
  assert.equal(reopened.revision, 7)
  assert.deepEqual(reopened.draft, next)
  assert.equal(reopened.draftingBrief.notApplicable, undefined)
  assert.equal(reopened.draftingBrief.commercialDates, undefined)
  assert.deepEqual((await readContract(pool, scope, 6)).draftingBrief.notApplicable, ["commercialDates"])

  const retried = await createContract(pool, scope, original.title)
  assert.deepEqual(retried, { id: contractId, title: original.title })
  assert.equal(await createContract(pool, scope, "Different title on the same request"), null)
  assert.deepEqual(await readContract(pool, scope), reopened)
  assert.deepEqual(await readContract(pool, scope, 1), original)

  await owner.goto(project + "/people")
  const colleague = { email: "reader@example.test", name: "Synthetic brief reader", role: "reader", password }
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  const readerContract = await reader.goto(contract)
  await reader.getByText(/Our role · Synthetic supplier role/).waitFor()
  const readerHtml = await readerContract.text()
  assert(!readerHtml.includes(brief.ourParty) && !readerHtml.includes(brief.agreedTerms))
  assert.equal((await reader.request.get(contract + "/settings")).status(), 404)
  assert.equal((await reader.request.get(project + "/contracts/new?method=blank")).status(), 404)
  const grant = (await listProjectAccess(pool, scope)).find(person => person.email === colleague.email)
  assert(grant)
  const denied = { ...scope, actorId: grant.id, contractId: randomUUID() }
  assert.equal(await createContract(pool, denied, "Reader cannot create a draft"), null)
  assert.equal(await readContract(pool, { ...denied, actorId: scope.actorId }), null)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
