// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractDraftingBrief, createContract, readContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { chooseInsert } from "../../browser/contract-page.mjs"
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
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Contract parties"))
  assert(await createContract(pool, scope, "Synthetic party agreement"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const options = contract + "/settings/party-names"
  const transactionOptions = contract + "/settings/transaction-terms"
  const empty = await owner.request.get(options)
  assert.equal(empty.status(), 200)
  assert.deepEqual(await empty.json(), [])
  const emptyTerms = await owner.request.get(transactionOptions)
  assert.equal(emptyTerms.status(), 200)
  assert.deepEqual(await emptyTerms.json(), [])
  assert.equal((await owner.request.get(project + "/contracts/" + randomUUID() + "/settings/transaction-terms")).status(), 404)
  const unavailable = await owner.request.get(project + "/contracts/" + randomUUID() + "/settings/party-names")
  assert.equal(unavailable.status(), 404)

  const brief = {
    ourParty: "Fictional Supplier Limited", otherParty: "Sample Client Limited", agreedTerms: "Private commercial fixture",
    paymentBasis: "£3,000 on delivery", paymentCurrency: "GBP", notApplicable: ["commercialDates"],
  }
  const saveBrief = (base, fields) => changeContractDraftingBrief(pool, scope, { base, brief: fields, requestId: randomUUID() })
  assert.equal((await saveBrief(1, brief)).status, "saved")
  assert.match((await owner.request.get(options)).headers()["cache-control"], /no-store/)
  assert.deepEqual(await (await owner.request.get(options)).json(), [
    { field: "ourParty", value: brief.ourParty, revision: 2 },
    { field: "otherParty", value: brief.otherParty, revision: 2 },
  ])
  const terms = await owner.request.get(transactionOptions)
  assert.equal(terms.status(), 200)
  assert.match(terms.headers()["cache-control"], /no-store/)
  assert.deepEqual(await terms.json(), [
    { field: "paymentBasis", value: brief.paymentBasis, revision: 2 },
    { field: "paymentCurrency", value: brief.paymentCurrency, revision: 2 },
  ])

  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  await canvas.locator(".tiptap p").first().click()
  await chooseInsert(owner, "Text variable")
  const dialog = owner.getByRole("dialog", { name: "Insert text variable", exact: true })
  await dialog.getByLabel("Variable name", { exact: true }).fill("Contract customer")
  const load = button(dialog, "Load party names from the drafting brief")
  await owner.route(options, route => route.fulfill({ status: 503 }), { times: 1 })
  await load.click()
  await dialog.getByRole("alert").getByText(/Could not load party names/).waitFor()
  const value = dialog.getByLabel("Text value", { exact: true })
  assert(await value.isEditable())
  await load.click()
  await dialog.getByLabel("Drafting brief party name", { exact: true }).selectOption({
    label: `Other party · ${brief.otherParty} · Revision 2`,
  })
  assert.equal(await value.inputValue(), brief.otherParty)
  assert.equal((await readContract(pool, scope)).revision, 2)
  await button(dialog, "Insert variable").click()
  const name = canvas.locator(".contract-text-variable").filter({ hasText: brief.otherParty })
  await name.waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)

  await canvas.locator(".tiptap p").first().click()
  await owner.keyboard.press("End")
  await chooseInsert(owner, "Text variable")
  await dialog.getByLabel("Variable name", { exact: true }).fill("Contract payment")
  const loadTerms = button(dialog, "Load transaction terms from the drafting brief")
  await owner.route(transactionOptions, route => route.fulfill({ status: 503 }), { times: 1 })
  await loadTerms.click()
  await dialog.getByRole("alert").getByText(/Could not load transaction terms/).waitFor()
  assert(await value.isEditable())
  await loadTerms.click()
  await dialog.getByLabel("Drafting brief transaction term", { exact: true }).selectOption({
    label: `Payment amounts or basis · ${brief.paymentBasis} · Revision 3`,
  })
  assert.equal(await value.inputValue(), brief.paymentBasis)
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.equal(await canvas.locator(".contract-text-variable").filter({ hasText: brief.paymentBasis }).count(), 0)
  await button(dialog, "Insert variable").click()
  const payment = canvas.locator(".contract-text-variable").filter({ hasText: brief.paymentBasis })
  await payment.waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 4)

  const newName = "New Sample Customer Limited"
  const newPrice = "£4,000 on delivery"
  const commercialDates = "Five working days after acceptance"
  assert.equal((await saveBrief(saved.revision, {
    ...brief, otherParty: newName, paymentBasis: newPrice, commercialDates, notApplicable: [],
  })).status, "saved")
  await owner.reload()
  await name.waitFor()
  await payment.waitFor()
  assert.equal(await canvas.getByText(newName, { exact: true }).count(), 0)
  assert.equal(await canvas.getByText(newPrice, { exact: true }).count(), 0)
  assert.deepEqual((await (await owner.request.get(options)).json())[1], { field: "otherParty", value: newName, revision: 5 })
  assert.deepEqual(await (await owner.request.get(transactionOptions)).json(), [
    { field: "paymentBasis", value: newPrice, revision: 5 },
    { field: "paymentCurrency", value: brief.paymentCurrency, revision: 5 },
    { field: "commercialDates", value: commercialDates, revision: 5 },
  ])
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: saved.revision, name: "Party client copy" })
  const print = contract + "/versions/" + snapshot.id + "/print/content"
  const document = await owner.request.get(print)
  assert.equal(document.status(), 200)
  const html = await document.text()
  assert.match(html, /Sample Client Limited/)
  assert(html.includes(brief.paymentBasis))
  assert.doesNotMatch(html, /New Sample Customer Limited|Private commercial fixture|Contract customer|Contract payment/)
  assert(!html.includes(newPrice))

  await owner.goto(project + "/people")
  const invited = { name: "Synthetic Reader", email: "party-reader@example.test", role: "reader", password }
  await registerColleague(owner, reader, invited)
  await enrolFirstSession(reader, { origin, ...invited })
  assert.equal((await reader.request.get(options)).status(), 404)
  assert.equal((await reader.request.get(transactionOptions)).status(), 404)
  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  assert.equal((await owner.request.get(options)).status(), 404)
  assert.equal((await owner.request.get(transactionOptions)).status(), 404)
  assert.equal((await owner.request.get(print)).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
