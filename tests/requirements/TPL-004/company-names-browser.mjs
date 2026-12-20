// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { changeContractCompanyProfile, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const files = await mkdtemp(join(tmpdir(), "crossclause-company-names-"))
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Versioned company names"))
  assert(await createContract(pool, scope, "Synthetic company variable agreement"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const namesOnly = contract + "/settings/company-names"
  const registrationOnly = namesOnly + "?include=registration"
  const options = namesOnly + "?include=details"
  const payment = namesOnly + "?include=payment"
  const empty = await owner.request.get(options)
  assert.equal(empty.status(), 200)
  assert.deepEqual(await empty.json(), [])
  assert.deepEqual(await (await owner.request.get(payment)).json(), [])
  assert.equal((await owner.request.get(project + "/contracts/" + randomUUID() + "/settings/company-names?include=registration")).status(), 404)

  const registeredAddress = [
    "18 Foundry Lane", "The former tram workshop, registered reception and company records office",
    "Attention: Company Secretary, third floor, West Building, entrance via Regent Street",
    "Grounds of the fictional Northbank Industrial Estate, near the old distribution yard",
    "Northbank Commercial Quarter, Example District", "YO1 8QT, York, North Yorkshire, United Kingdom",
  ].join("\n")
  const printedAddress = registeredAddress.replace(/\s+/gu, " ")
  assert(printedAddress.length > 300)
  const details = {
    legalName: "Fictional Studio Limited", tradingName: "Sample Design", registrationCountry: "United Kingdom",
    registrationNumber: "01234567", vatNumber: "GB123456789", taxIdentifier: "Private tax identifier fixture",
    registeredAddress, paymentTerms: "Pay thirty days after receipt of an undisputed invoice.\nSend the remittance advice to the accounts team.",
  }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 0, requestId: randomUUID(), details }), "saved")
  const available = await owner.request.get(options)
  assert.equal(available.status(), 200)
  assert.match(available.headers()["cache-control"], /no-store/)
  const names = [
    { field: "legalName", value: details.legalName, version: 1 },
    { field: "tradingName", value: details.tradingName, version: 1 },
  ]
  const companyFields = [...names,
    { field: "registrationCountry", value: details.registrationCountry, version: 1 },
    { field: "registrationNumber", value: details.registrationNumber, version: 1 },
    { field: "vatNumber", value: details.vatNumber, version: 1 },
  ]
  const addressField = { field: "registeredAddress", value: printedAddress, version: 1 }
  const printedTerms = details.paymentTerms.replace(/\s+/gu, " ")
  const termsField = { field: "paymentTerms", value: printedTerms, version: 1 }
  const allowedTerms = await owner.request.get(payment)
  assert.equal(allowedTerms.status(), 200)
  assert.equal(allowedTerms.headers()["cache-control"], "private, no-store")
  assert.deepEqual(await allowedTerms.json(), [termsField])
  assert.deepEqual(await available.json(), [...companyFields, addressField])
  assert.deepEqual(await (await owner.request.get(registrationOnly)).json(), companyFields)
  assert.deepEqual(await (await owner.request.get(namesOnly)).json(), names)

  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  await canvas.locator(".tiptap p").first().click()
  await button(owner, "Insert text variable").click()
  const dialog = owner.getByRole("dialog", { name: "Insert text variable", exact: true })
  await dialog.getByLabel("Variable name", { exact: true }).fill("Our legal name")
  const load = button(dialog, "Load company details")
  await owner.route(url => url.href === options, async route => route.fulfill({ status: 503 }), { times: 1 })
  await load.click()
  await dialog.getByRole("alert").getByText(/Could not load company details/).waitFor()
  assert(await dialog.getByLabel("Text value", { exact: true }).isEditable())
  await load.click()
  const chooser = dialog.getByLabel("Company profile field", { exact: true })
  await chooser.selectOption({ label: `Legal name · ${details.legalName} · Profile version 1` })
  assert.equal(await dialog.getByLabel("Text value", { exact: true }).inputValue(), details.legalName)
  assert.equal((await readContract(pool, scope)).revision, 1)
  await button(dialog, "Insert variable").click()
  await canvas.getByText(details.legalName, { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 2)

  const changed = { ...details, legalName: "Fictional Studio Holdings Limited", registrationNumber: "07654321", vatNumber: "",
    registeredAddress: "99 Later Street, London", paymentTerms: "Unselected company payment terms." }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 1, requestId: randomUUID(), details: changed }), "saved")
  await owner.reload()
  await canvas.getByText(details.legalName, { exact: true }).waitFor()
  assert.equal(await canvas.getByText(changed.legalName, { exact: true }).count(), 0)
  const latest = await owner.request.get(options)
  const latestFields = await latest.json()
  assert.deepEqual(latestFields[0], { field: "legalName", value: changed.legalName, version: 2 })
  assert.deepEqual(latestFields.find(field => field.field === "registrationNumber"),
    { field: "registrationNumber", value: changed.registrationNumber, version: 2 })
  assert(!latestFields.some(field => field.field === "vatNumber"))
  assert.deepEqual(latestFields.find(field => field.field === "registeredAddress"),
    { field: "registeredAddress", value: changed.registeredAddress, version: 2 })
  assert.deepEqual(await (await owner.request.get(payment)).json(), [{ field: "paymentTerms", value: changed.paymentTerms, version: 2 }])

  await canvas.locator(".tiptap p").first().click()
  await owner.keyboard.press("End")
  await button(owner, "Insert text variable").click()
  await dialog.getByLabel("Variable", { exact: true }).selectOption({ label: "Our legal name" })
  await load.click()
  await chooser.selectOption({ label: `Legal name · ${changed.legalName} · Profile version 2` })
  await dialog.getByText("Current value · " + details.legalName, { exact: true }).waitFor()
  await dialog.getByText(`Selected source · Legal name · ${changed.legalName} · Profile version 2`, { exact: true }).waitFor()
  assert.equal(await dialog.getByLabel("New text value", { exact: true }).inputValue(), changed.legalName)
  assert.equal((await readContract(pool, scope)).revision, saved.revision)
  assert(await button(dialog, "Insert variable").isDisabled())
  await dialog.getByLabel("Variable", { exact: true }).selectOption("")
  await chooser.waitFor({ state: "hidden" })
  assert.equal(await dialog.getByLabel("Text value", { exact: true }).inputValue(), "")
  await button(dialog, "Close variable form").click()
  await canvas.getByText(details.legalName, { exact: true }).waitFor()
  const pinned = await changeContractCompanyProfile(pool, scope, { requestId: randomUUID(), base: saved.revision, version: 1 })
  assert.equal(pinned.status, "saved")
  const selected = await owner.request.get(options)
  assert.deepEqual(await selected.json(), [...companyFields, addressField])
  assert.deepEqual(await (await owner.request.get(payment)).json(), [termsField])
  const beforeNumber = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: pinned.revision, name: "Before selecting registration" })
  assert(beforeNumber)
  await owner.reload()
  await canvas.locator(".tiptap p").first().click()
  await owner.keyboard.press("End")
  await button(owner, "Insert text variable").click()
  await dialog.getByLabel("Variable name", { exact: true }).fill("Our company registration number")
  await load.click()
  await chooser.selectOption({ label: `VAT registration number · ${details.vatNumber} · Profile version 1` })
  assert.equal(await dialog.getByLabel("Text value", { exact: true }).inputValue(), details.vatNumber)
  await chooser.selectOption({ label: `Company registration number · ${details.registrationNumber} · Profile version 1` })
  assert.equal(await dialog.getByLabel("Text value", { exact: true }).inputValue(), details.registrationNumber)
  assert.equal((await readContract(pool, scope)).revision, pinned.revision)
  await button(dialog, "Insert variable").click()
  await canvas.getByText(details.registrationNumber, { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const registered = await readContract(pool, scope)
  assert.equal(registered.revision, pinned.revision + 1)

  await canvas.locator(".tiptap p").first().click()
  await owner.keyboard.press("End")
  const saveParagraph = owner.waitForResponse(response => response.url() === contract && response.request().method() === "POST")
  await owner.keyboard.press("Enter")
  assert((await saveParagraph).ok())
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const beforeAddress = await readContract(pool, scope)
  assert.equal(beforeAddress.revision, registered.revision + 1)
  await canvas.locator(".tiptap p").nth(1).click()
  await button(owner, "Insert text variable").click()
  await dialog.getByLabel("Variable name", { exact: true }).fill("Our registered address")
  await load.click()
  await chooser.selectOption({ value: "registeredAddress" })
  assert.equal(await dialog.getByLabel("Text value", { exact: true }).inputValue(), printedAddress)
  assert.equal((await readContract(pool, scope)).revision, beforeAddress.revision)
  await button(dialog, "Insert variable").click()
  await canvas.getByText(printedAddress, { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const addressed = await readContract(pool, scope)
  assert.equal(addressed.revision, beforeAddress.revision + 1)

  await canvas.locator(".tiptap p").nth(1).click()
  await owner.keyboard.press("End")
  await button(owner, "Insert text variable").click()
  await dialog.getByLabel("Variable name", { exact: true }).fill("Our standard terms")
  const loadTerms = button(dialog, "Load standard payment terms")
  await owner.route(url => url.href === payment, route => route.fulfill({ status: 503 }), { times: 1 })
  await loadTerms.click()
  await dialog.getByRole("alert").getByText(/Could not load standard payment terms/).waitFor()
  const value = dialog.getByLabel("Text value", { exact: true })
  assert(await value.isEditable())
  await loadTerms.click()
  const terms = dialog.getByLabel("Company payment terms", { exact: true })
  await terms.selectOption({ label: "Standard payment terms · Profile version 1" })
  assert.equal(await value.inputValue(), printedTerms)
  assert.equal((await readContract(pool, scope)).revision, addressed.revision)
  const reviewedTerms = printedTerms.replace("thirty days", "forty days")
  await value.fill(reviewedTerms)
  await button(dialog, "Insert variable").click()
  await canvas.getByText(reviewedTerms, { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const withTerms = await readContract(pool, scope)
  assert.equal(withTerms.revision, addressed.revision + 1)

  const furtherChange = { ...changed, registrationNumber: "08123456", registeredAddress: "", paymentTerms: "" }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 2, requestId: randomUUID(), details: furtherChange }), "saved")
  await owner.reload()
  await canvas.getByText(details.registrationNumber, { exact: true }).waitFor()
  await canvas.getByText(printedAddress, { exact: true }).waitFor()
  await canvas.getByText(reviewedTerms, { exact: true }).waitFor()
  assert.equal(await canvas.getByText(furtherChange.registrationNumber, { exact: true }).count(), 0)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: withTerms.revision, name: "Company details client copy" })
  assert(snapshot)
  const oldPrint = await owner.request.get(contract + "/versions/" + beforeNumber.id + "/print/content")
  assert.equal(oldPrint.status(), 200)
  assert.doesNotMatch(await oldPrint.text(), /01234567|18 Foundry Lane|undisputed invoice/)
  const print = contract + "/versions/" + snapshot.id + "/print"
  const document = await owner.request.get(print + "/content")
  assert.equal(document.status(), 200)
  const html = await document.text()
  assert.match(html, /Fictional Studio Limited/)
  assert.match(html, /01234567/)
  assert(html.includes(printedAddress))
  assert(html.includes(reviewedTerms))
  assert.doesNotMatch(html, /07654321|08123456|GB123456789|Fictional Studio Holdings|99 Later Street|Private tax identifier fixture|Pay thirty days|Unselected company payment terms|Our standard terms|Our legal name|Our registered address/)
  await owner.goto(print)
  const [download] = await Promise.all([owner.waitForEvent("download"), owner.getByRole("link", { name: "Download Word draft", exact: true }).click()])
  const word = join(files, "company-name.docx")
  await download.saveAs(word)
  const xml = execFileSync("unzip", ["-p", word, "word/document.xml"], { encoding: "utf8" })
  assert.match(xml, /Fictional Studio Limited/)
  assert.match(xml, /01234567/)
  assert(xml.includes(printedAddress))
  assert(xml.includes(reviewedTerms))
  assert.doesNotMatch(xml, /07654321|08123456|GB123456789|Fictional Studio Holdings|99 Later Street|Private tax identifier fixture|Pay thirty days|Unselected company payment terms|Our standard terms|Our legal name|Our registered address/)

  await owner.goto(project + "/people")
  const invited = { name: "Synthetic Editor", email: "profile-name-editor@example.test", role: "editor", password }
  await registerColleague(owner, editor, invited)
  await enrolFirstSession(editor, { origin, ...invited })
  assert.equal((await editor.request.get(options)).status(), 404)
  assert.equal((await editor.request.get(payment)).status(), 404)
  await editor.goto(contract)
  await editor.getByTestId("canvas").getByText(details.legalName, { exact: true }).waitFor()
  await editor.getByTestId("canvas").locator(".tiptap p").first().click()
  await editor.keyboard.press("End")
  await button(editor, "Insert text variable").click()
  const editorDialog = editor.getByRole("dialog", { name: "Insert text variable", exact: true })
  await editorDialog.getByLabel("Variable name", { exact: true }).waitFor()
  assert.equal(await button(editorDialog, "Load company details").count(), 0)
  assert.equal(await button(editorDialog, "Load standard payment terms").count(), 0)
  await editorDialog.getByLabel("Variable", { exact: true }).selectOption({ label: "Our legal name" })
  assert.equal(await button(editorDialog, "Load company details").count(), 0)
  assert.equal(await button(editorDialog, "Load standard payment terms").count(), 0)
  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(owner, "Apply language").click()
  await owner.getByLabel("Язык интерфейса", { exact: true }).waitFor()
  await owner.goto(contract)
  await canvas.locator(".tiptap p").first().click()
  await owner.keyboard.press("End")
  await button(owner, "Вставить текстовую переменную").click()
  const translated = owner.getByRole("dialog", { name: "Вставить текстовую переменную", exact: true })
  await button(translated, "Загрузить данные компании").click()
  await translated.getByLabel("Поле профиля компании", { exact: true }).getByRole("option", {
    name: `Регистрационный номер компании · ${details.registrationNumber} · Версия профиля 1`, exact: true,
  }).waitFor({ state: "attached" })
  await translated.getByLabel("Поле профиля компании", { exact: true }).getByRole("option", {
    name: `Юридический адрес · ${printedAddress} · Версия профиля 1`, exact: true,
  }).waitFor({ state: "attached" })
  await button(translated, "Загрузить стандартные условия оплаты").click()
  await translated.getByLabel("Условия оплаты компании", { exact: true }).getByRole("option", {
    name: "Стандартные условия оплаты · Версия профиля 1", exact: true,
  }).waitFor({ state: "attached" })
  assert.equal((await readContract(pool, scope)).revision, withTerms.revision)
  const unpinned = await changeContractCompanyProfile(pool, scope, { requestId: randomUUID(), base: withTerms.revision, version: null })
  assert.equal(unpinned.status, "saved")
  assert.deepEqual(await (await owner.request.get(payment)).json(), [])

  await owner.reload()
  const legalName = canvas.locator("[data-text-variable]").filter({ hasText: details.legalName })
  const legalNameId = await legalName.getAttribute("data-text-variable")
  assert(legalNameId)
  const occurrences = canvas.locator(`[data-text-variable="${legalNameId}"]`)
  async function openExistingLegalName() {
    await occurrences.first().click()
    await owner.keyboard.press("ArrowLeft")
    await owner.waitForFunction(() => getSelection()?.isCollapsed)
    await button(owner, "Вставить текстовую переменную").click()
    await translated.getByLabel("Переменная", { exact: true }).selectOption({ label: "Our legal name" })
  }
  await openExistingLegalName()
  const copySave = owner.waitForResponse(response => response.url() === contract && response.request().method() === "POST")
  await button(translated, "Вставить переменную").click()
  assert((await copySave).ok())
  await occurrences.nth(1).waitFor()
  assert.equal((await readContract(pool, scope)).revision, unpinned.revision + 1)
  await openExistingLegalName()
  await button(translated, "Загрузить данные компании").click()
  await translated.getByLabel("Поле профиля компании", { exact: true }).selectOption({
    label: `Юридическое наименование · ${changed.legalName} · Версия профиля 3`,
  })
  assert.deepEqual(await occurrences.allTextContents(), [details.legalName, details.legalName])
  const refreshSave = owner.waitForResponse(response => response.url() === contract && response.request().method() === "POST")
  await button(translated, "Обновить все вхождения").click()
  assert((await refreshSave).ok())
  await owner.reload()
  await occurrences.filter({ hasText: changed.legalName }).nth(1).waitFor()
  assert.deepEqual(await occurrences.allTextContents(), [changed.legalName, changed.legalName])
  const refreshed = await readContract(pool, scope)
  assert.equal(refreshed.revision, unpinned.revision + 2)
  const previousClientCopy = await owner.request.get(print + "/content")
  assert.match(await previousClientCopy.text(), /Fictional Studio Limited/)

  await openExistingLegalName()
  await button(translated, "Загрузить данные компании").click()
  await translated.getByLabel("Поле профиля компании", { exact: true }).selectOption({ value: "tradingName" })
  await translated.getByText(`Выбранный источник · Торговое наименование · ${furtherChange.tradingName} · Версия профиля 3`,
    { exact: true }).waitFor()
  const usageList = translated.getByRole("list", { name: "Места использования", exact: true })
  const openUses = await usageList.getByRole("listitem").allTextContents()
  assert(openUses.length > 0)

  const colleague = (await listProjectAccess(pool, scope)).find(grant => grant.email === invited.email)
  assert(colleague)
  const replacementClause = "clause-" + randomUUID()
  const competing = await saveContract(pool, { ...scope, actorId: colleague.id }, {
    requestId: randomUUID(), base: refreshed.revision,
    draft: {
      order: [replacementClause],
      clauses: {
        [replacementClause]: {
          type: "doc", attrs: { title: "Replacement clause" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "The colleague saved new wording." }] }],
        },
      },
    },
  })
  assert.equal(competing.status, "saved")
  await canvas.locator(`[data-clause="${replacementClause}"]`).waitFor({ state: "attached" })
  assert.equal(await occurrences.count(), 0)
  assert.deepEqual(await usageList.getByRole("listitem").allTextContents(), openUses)
  await button(translated, "Обновить все вхождения").click()
  await translated.getByRole("alert").getByText(/Откройте форму заново/).waitFor()
  const afterCompetingSave = await readContract(pool, scope)
  assert.equal(afterCompetingSave.revision, refreshed.revision + 1)
  assert.deepEqual(afterCompetingSave.draft.order, [replacementClause])

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  assert.equal((await owner.request.get(options)).status(), 404)
  assert.equal((await owner.request.get(payment)).status(), 404)
  assert.equal((await owner.request.get(print + "/content")).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end(), rm(files, { recursive: true, force: true })])
}
