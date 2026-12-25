// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { draftTextVariables } from "../../../src/lib/text-variables.ts"
import { saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseInsert } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId } = process.env
const pool = new Pool({ connectionString: db })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID() }
  const contract = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`
  assert(await createProject(pool, scope, scope.projectId, "Shared values project"))
  assert(await createContract(pool, scope, "Synthetic shared values agreement", { id: "sow", version: 1 }))

  const profile = { legalName: "Alder Fixture Limited", tradingName: "", registrationCountry: "United Kingdom", registrationNumber: "",
    taxIdentifier: "", registeredAddress: "", paymentTerms: "" }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 0, requestId: randomUUID(), details: profile }), "saved")
  const { draft } = await readContract(pool, scope)
  const [first, second] = draft.order
  const price = { id: randomUUID(), name: "Fixed price", value: "£20,000" }
  const company = { id: randomUUID(), name: "Our legal name", value: profile.legalName }
  const text = value => ({ type: "text", text: value })
  const use = attrs => ({ type: "textVariable", attrs })
  draft.clauses[first].content = [{ type: "paragraph", content: [text("Supplier: "), use(company), text(" charges "), use(price), text(".")] }]
  draft.clauses[second].content = [{ type: "paragraph",
    content: [use(company), text(" is owed "), use(price), text(". An earlier typed quote was £20,000 for Alder Fixture Limited.")] }]
  const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
  assert.equal(saved.revision, 2)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Before the new price" })
  assert(snapshot)

  const canvas = owner.getByTestId("canvas")
  const dialog = owner.getByRole("dialog", { name: "Insert text variable", exact: true })
  const tokens = id => canvas.locator(`[data-text-variable="${id}"]`)
  async function updateAll() {
    const saving = owner.waitForResponse(response => response.url() === contract && response.request().method() === "POST")
    await button(dialog, "Update all uses").click()
    assert((await saving).ok())
  }
  async function openField(name, uses = 2) {
    await canvas.locator(`[data-clause="${first}"] .clause-body p`).first().click({ position: { x: 20, y: 8 } })
    await owner.keyboard.press("End")
    await chooseInsert(owner, "Text variable")
    await dialog.getByLabel("Variable", { exact: true }).selectOption({ label: name })
    assert.equal(await dialog.getByRole("list", { name: "Current uses" }).getByRole("listitem").count(), uses)
  }
  const revision = async () => (await readContract(pool, scope)).revision

  // One update reaches both uses in one revision and leaves the typed figure alone.
  await owner.goto(contract)
  await openField(price.name)
  await dialog.getByLabel("New text value", { exact: true }).fill("£24,000")
  await updateAll()
  assert.deepEqual(await tokens(price.id).allTextContents(), ["£24,000", "£24,000"])
  await canvas.getByText("An earlier typed quote was £20,000 for Alder Fixture Limited.", { exact: false }).waitFor()
  assert.equal(await revision(), 3)

  // The same holds for a name taken from a newer company profile.
  const renamed = "Alder and Birch Fixture Limited"
  assert.equal(await saveCompanyProfile(pool, scope, { base: 1, requestId: randomUUID(), details: { ...profile, legalName: renamed } }), "saved")
  await owner.reload()
  await openField(company.name)
  await button(dialog, "Load company details").click()
  await dialog.getByLabel("Company profile field", { exact: true }).selectOption({ label: `Legal name · ${renamed} · Profile version 2` })
  assert.equal(await revision(), 3)
  await updateAll()
  await owner.reload()
  await tokens(company.id).nth(1).waitFor()
  assert.deepEqual(await tokens(company.id).allTextContents(), [renamed, renamed])
  const updated = await readContract(pool, scope)
  assert.equal(updated.revision, 4)
  assert.deepEqual(draftTextVariables(updated.draft).get(price.id).value, "£24,000")
  assert(JSON.stringify(updated.draft).includes("An earlier typed quote was £20,000 for Alder Fixture Limited."))
  const print = await owner.request.get(`${contract}/versions/${snapshot.id}/print/content`)
  assert.equal(print.status(), 200)
  const printed = await print.text()
  assert(printed.includes("£20,000") && printed.includes(profile.legalName))
  assert(!printed.includes("£24,000") && !printed.includes(renamed))

  // A colleague removes an affected clause and the page receives it before the update.
  const removeClause = async (base, clause) => {
    const { draft } = await readContract(pool, scope)
    draft.order = draft.order.filter(id => id !== clause)
    delete draft.clauses[clause]
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
  }
  await openField(price.name)
  await dialog.getByLabel("New text value", { exact: true }).fill("£30,000")
  await removeClause(4, second)
  await canvas.locator(`[data-clause="${second}"]`).waitFor({ state: "detached" })
  await button(dialog, "Update all uses").click()
  await dialog.getByText("Reopen the variable form to use the current document.", { exact: true }).waitFor()
  assert.deepEqual(await tokens(price.id).allTextContents(), ["£24,000"])
  assert.equal(await revision(), 5)

  // The same removal while live updates are cut off is caught when the draft is saved.
  const restored = await readContract(pool, scope)
  restored.draft.order.splice(1, 0, second)
  restored.draft.clauses[second] = updated.draft.clauses[second]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 5, draft: restored.draft })).revision, 6)
  let held = 0
  await owner.route(url => url.pathname.endsWith("/events"), route => { held += 1; return route.abort() })
  await owner.goto(contract)
  await openField(price.name)
  assert(held > 0)
  await dialog.getByLabel("New text value", { exact: true }).fill("£30,000")
  await removeClause(6, second)
  await button(dialog, "Update all uses").click()
  const notice = owner.getByRole("alert").filter({ hasText: /^Fixed price: your change was not applied/ })
  await notice.waitFor()
  await canvas.locator(`[data-clause="${second}"]`).waitFor({ state: "detached" })
  assert.deepEqual(await tokens(price.id).allTextContents(), ["£24,000"])
  if (process.env.PROBE) await owner.screenshot({ path: process.env.PROBE })
  const current = await readContract(pool, scope)
  assert.equal(current.revision, 7)
  assert(!JSON.stringify(current.draft).includes("£30,000"))

  // Reopening the form shows the remaining clause, applies the value and clears the message.
  await openField(price.name, 1)
  await dialog.getByLabel("New text value", { exact: true }).fill("£30,000")
  await updateAll()
  assert.equal(await revision(), 8)
  assert.deepEqual(await tokens(price.id).allTextContents(), ["£30,000"])
  assert.equal(await notice.count(), 0)

  // The earlier value also returns when the same clause needs a manual choice.
  await openField(price.name, 1)
  await dialog.getByLabel("New text value", { exact: true }).fill("£36,000")
  const rival = (await readContract(pool, scope)).draft
  rival.clauses[first].content[0].content.at(-1).text = " monthly;"
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 8, draft: rival })).revision, 9)
  await button(dialog, "Update all uses").click()
  await owner.keyboard.press("Backspace")
  await owner.keyboard.type(" yearly!")
  await notice.waitFor()
  await button(owner, "Compare changes").click()
  const comparison = owner.getByRole("dialog", { name: "Compare draft changes", exact: true })
  assert.equal(await comparison.getByText("£36,000").count(), 0)
  await comparison.getByRole("radio", { name: "My version", exact: true }).check()
  const resolving = owner.waitForResponse(response => response.url() === contract && response.request().method() === "POST")
  await button(comparison, "Apply resolution").click()
  assert((await resolving).ok())
  assert.deepEqual(await tokens(price.id).allTextContents(), ["£30,000"])
  const resolved = await readContract(pool, scope)
  assert.equal(resolved.revision, 10)
  const wording = JSON.stringify(resolved.draft)
  assert(wording.includes(" yearly!") && wording.includes("£30,000") && !wording.includes("£36,000"))
  await button(owner, "Dismiss this message").click()
  await notice.waitFor({ state: "detached" })
} finally {
  await Promise.all([browser.close(), pool.end()])
}
