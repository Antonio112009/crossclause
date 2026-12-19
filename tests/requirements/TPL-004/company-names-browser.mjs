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
import { changeContractCompanyProfile, createContract, readContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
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
  const options = contract + "/settings/company-names"
  const empty = await owner.request.get(options)
  assert.equal(empty.status(), 200)
  assert.deepEqual(await empty.json(), [])
  assert.equal((await owner.request.get(project + "/contracts/" + randomUUID() + "/settings/company-names")).status(), 404)

  const details = {
    legalName: "Fictional Studio Limited", tradingName: "Sample Design", registrationCountry: "United Kingdom",
    registrationNumber: "00000000", taxIdentifier: "Private tax identifier fixture",
    registeredAddress: "Private address fixture", paymentTerms: "Private payment terms fixture",
  }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 0, requestId: randomUUID(), details }), "saved")
  const available = await owner.request.get(options)
  assert.equal(available.status(), 200)
  assert.match(available.headers()["cache-control"], /no-store/)
  assert.deepEqual(await available.json(), [
    { field: "legalName", value: details.legalName, version: 1 },
    { field: "tradingName", value: details.tradingName, version: 1 },
  ])

  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  await canvas.locator(".tiptap p").first().click()
  await button(owner, "Insert text variable").click()
  const dialog = owner.getByRole("dialog", { name: "Insert text variable", exact: true })
  await dialog.getByLabel("Variable name", { exact: true }).fill("Our legal name")
  const load = button(dialog, "Load company names")
  await owner.route(options, async route => route.fulfill({ status: 503 }), { times: 1 })
  await load.click()
  await dialog.getByRole("alert").getByText(/Could not load company names/).waitFor()
  assert(await dialog.getByLabel("Text value", { exact: true }).isEditable())
  await load.click()
  const chooser = dialog.getByLabel("Company profile name", { exact: true })
  await chooser.selectOption({ label: `Legal name · ${details.legalName} · Profile version 1` })
  assert.equal(await dialog.getByLabel("Text value", { exact: true }).inputValue(), details.legalName)
  assert.equal((await readContract(pool, scope)).revision, 1)
  await button(dialog, "Insert variable").click()
  await canvas.getByText(details.legalName, { exact: true }).waitFor()
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 2)

  const changed = { ...details, legalName: "Fictional Studio Holdings Limited" }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 1, requestId: randomUUID(), details: changed }), "saved")
  await owner.reload()
  await canvas.getByText(details.legalName, { exact: true }).waitFor()
  assert.equal(await canvas.getByText(changed.legalName, { exact: true }).count(), 0)
  const latest = await owner.request.get(options)
  assert.deepEqual((await latest.json())[0], { field: "legalName", value: changed.legalName, version: 2 })
  const pinned = await changeContractCompanyProfile(pool, scope, { requestId: randomUUID(), base: saved.revision, version: 1 })
  assert.equal(pinned.status, "saved")
  const selected = await owner.request.get(options)
  assert.deepEqual(await selected.json(), [
    { field: "legalName", value: details.legalName, version: 1 },
    { field: "tradingName", value: details.tradingName, version: 1 },
  ])
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: pinned.revision, name: "Company name client copy" })
  assert(snapshot)
  const print = contract + "/versions/" + snapshot.id + "/print"
  const document = await owner.request.get(print + "/content")
  assert.equal(document.status(), 200)
  const html = await document.text()
  assert.match(html, /Fictional Studio Limited/)
  assert.doesNotMatch(html, /Fictional Studio Holdings|Private address fixture|Private tax identifier fixture|Our legal name/)
  await owner.goto(print)
  const [download] = await Promise.all([owner.waitForEvent("download"), owner.getByRole("link", { name: "Download Word draft", exact: true }).click()])
  const word = join(files, "company-name.docx")
  await download.saveAs(word)
  const xml = execFileSync("unzip", ["-p", word, "word/document.xml"], { encoding: "utf8" })
  assert.match(xml, /Fictional Studio Limited/)
  assert.doesNotMatch(xml, /Fictional Studio Holdings|Private address fixture|Private tax identifier fixture|Our legal name/)

  await owner.goto(project + "/people")
  const invited = { name: "Synthetic Editor", email: "profile-name-editor@example.test", role: "editor", password }
  await registerColleague(owner, editor, invited)
  await enrolFirstSession(editor, { origin, ...invited })
  assert.equal((await editor.request.get(options)).status(), 404)
  await editor.goto(contract)
  await editor.getByTestId("canvas").getByText(details.legalName, { exact: true }).waitFor()
  await editor.getByTestId("canvas").locator(".tiptap p").first().click()
  await editor.keyboard.press("End")
  await button(editor, "Insert text variable").click()
  const editorDialog = editor.getByRole("dialog", { name: "Insert text variable", exact: true })
  await editorDialog.getByLabel("Variable name", { exact: true }).waitFor()
  assert.equal(await button(editorDialog, "Load company names").count(), 0)
  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  assert.equal((await owner.request.get(options)).status(), 404)
  assert.equal((await owner.request.get(print + "/content")).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end(), rm(files, { recursive: true, force: true })])
}
