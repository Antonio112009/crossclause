// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { writeFile } from "node:fs/promises"
import { Pool } from "pg"
import { PNG } from "pngjs"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { readLetterheadLogo } from "../../../src/server/letterhead-logo.ts"
import { listLetterheadVersions } from "../../../src/server/letterheads.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const inputPng = new PNG({ width: 80, height: 24 })
for (let index = 0; index < inputPng.data.length; index += 4) {
  inputPng.data.set([35, 75, 120, 255], index)
}
inputPng.gamma = 0.9
const original = PNG.sync.write(inputPng)
assert(original.includes(Buffer.from("gAMA")))
const file = { name: "synthetic-company-logo.png", mimeType: "image/png", buffer: original }

async function imageIn(frame) {
  const logo = frame.getByRole("img", { name: "Company logo", exact: true })
  await logo.waitFor()
  await logo.evaluate(image => image.decode())
  assert.deepEqual(await logo.evaluate(image => [image.naturalWidth, image.naturalHeight]), [80, 24])
  return logo
}

async function assertLogoAlignment(frame, alignment) {
  await frame.locator(`img.client-logo[data-alignment="${alignment}"]`).waitFor()
  const logo = await imageIn(frame)
  const { left, right } = await logo.evaluate(image => {
    const bounds = image.getBoundingClientRect()
    const header = image.parentElement.getBoundingClientRect()
    return { left: bounds.left - header.left, right: header.right - bounds.right }
  })
  if (alignment === "centre") {
    assert(Math.abs(left - right) <= 1 && left > 20, "the image is centred across the title block")
  } else {
    assert(Math.abs(alignment === "left" ? left : right) <= 1 && (alignment === "left" ? right : left) > 40,
      `the image aligns with the ${alignment} edge of the title block`)
  }
}

async function wordImage(page, trigger, fixture, alignment) {
  const [download] = await Promise.all([page.waitForEvent("download"), trigger.click()])
  if (fixture) await download.saveAs(fixture)
  const filename = await download.path()
  if (alignment) {
    const document = execFileSync("unzip", ["-p", filename, "word/document.xml"], { encoding: "utf8" })
    const logoParagraph = document.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)
      ?.find(paragraph => paragraph.includes("<w:drawing>"))
    assert(logoParagraph?.includes(`<w:jc w:val="${alignment}"`), "Word aligns the logo paragraph")
  }
  const entries = execFileSync("unzip", ["-Z1", filename], { encoding: "utf8" }).split("\n")
  const entry = entries.find(name => name.startsWith("word/media/") && name.endsWith(".png"))
  assert(entry)
  return execFileSync("unzip", ["-p", filename, entry])
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  await owner.goto(workspace + "/letterheads")
  await owner.getByLabel("Letterhead name", { exact: true }).fill("Synthetic company logo layout")
  const upload = owner.getByLabel("Company logo", { exact: true })
  const sample = owner.frameLocator('iframe[title="Sample contract layout"]')
  const invalidFile = { ...file, buffer: Buffer.from("The filename alone does not make this a PNG.") }
  await upload.setInputFiles(invalidFile)
  await owner.getByRole("alert").getByText(/Choose a static PNG/).waitFor()
  assert.equal(await owner.getByText(file.name, { exact: true }).count(), 0)
  await sample.getByRole("img", { name: "Company logo", exact: true }).waitFor({ state: "hidden" })
  assert.equal(new URL(owner.url()).searchParams.get("letterhead"), null)

  await upload.setInputFiles(file)
  const valid = await imageIn(sample)
  const sampleSource = await valid.getAttribute("src")
  await upload.setInputFiles(invalidFile)
  await owner.getByRole("alert").getByText(/Choose a static PNG/).waitFor()
  assert.equal(await (await imageIn(sample)).getAttribute("src"), sampleSource)
  await button(owner, "Undo last change").click()
  await sample.getByRole("img", { name: "Company logo", exact: true }).waitFor({ state: "hidden" })
  await button(owner, "Reset").click()
  await owner.getByLabel("Letterhead name", { exact: true }).fill("Synthetic company logo layout")
  await upload.setInputFiles(file)
  await imageIn(sample)
  await button(owner, "Create letterhead").click()
  await owner.waitForURL(url => url.searchParams.has("letterhead"))
  await imageIn(sample)
  const placement = owner.getByLabel("Logo alignment", { exact: true })
  assert.equal(await placement.inputValue(), "automatic")
  await assertLogoAlignment(sample, "left")
  await owner.getByLabel("Add a title page", { exact: true }).check()
  await assertLogoAlignment(sample, "centre")
  await button(owner, "Undo last change").click()
  await assertLogoAlignment(sample, "left")

  const designer = owner.url()
  const letterheadId = new URL(designer).searchParams.get("letterhead")
  const [version] = await listLetterheadVersions(pool, scope, letterheadId)
  assert.equal(version.logoAlignment, "automatic")
  assert.match(version.logoSha256, /^[0-9a-f]{64}$/)
  const asset = await readLetterheadLogo(pool, scope, version.logoSha256)
  assert(asset)
  assert.equal(asset.png.includes(Buffer.from("gAMA")), false)
  assert.deepEqual(PNG.sync.read(asset.png).data, inputPng.data)

  const otherOrganisation = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, otherOrganisation, "Synthetic unrelated logo organisation"))
  assert.equal(await readLetterheadLogo(pool, otherOrganisation, version.logoSha256), null)
  assert(await createProject(pool, scope, scope.projectId, "Synthetic logo project"))
  assert(await createContract(pool, scope, "Synthetic logo agreement"))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  for (const [page, role] of [[editor, "editor"], [reader, "reader"]]) {
    const colleague = { role, email: "brand-" + role + "@example.test", name: "Synthetic " + role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }

  await editor.goto(contract + "/settings")
  await editor.getByLabel("Letterhead", { exact: true }).selectOption(letterheadId + ":1")
  await button(editor, "Preview layout").click()
  const layout = editor.locator('iframe[title="Contract layout preview"]')
  await imageIn(editor.frameLocator('iframe[title="Contract layout preview"]'))
  const layoutResponse = await reader.request.get(new URL(await layout.getAttribute("src"), origin).href)
  assert.equal(layoutResponse.status(), 404)
  await button(editor, "Apply layout").click()
  await editor.waitForURL(contract)

  const pinned = await readContract(pool, scope)
  assert.equal(pinned.letterhead.logoSha256, version.logoSha256)
  assert.equal(pinned.letterhead.png, undefined)
  assert.deepEqual(await wordImage(editor, button(editor, "Download DOCX draft")), asset.png)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: pinned.revision, name: "Logo snapshot" })
  assert(snapshot)
  const print = contract + "/versions/" + snapshot.id + "/print"
  const logoUrl = contract + "/preview?revision=" + pinned.revision + "&asset=logo"
  assert.equal((await reader.request.get(logoUrl)).status(), 404)
  assert.equal((await reader.request.get(print + "/content")).status(), 404)

  await owner.goto(designer)
  await placement.selectOption("right")
  await assertLogoAlignment(sample, "right")
  await button(owner, "Undo last change").click()
  assert.equal(await placement.inputValue(), "automatic")
  await assertLogoAlignment(sample, "left")
  await placement.selectOption("centre")
  await assertLogoAlignment(sample, "centre")
  await button(owner, "Reset").click()
  await assertLogoAlignment(sample, "left")
  await placement.selectOption("right")
  await button(owner, "Save new version").click()
  await owner.getByText("Synthetic company logo layout · Version 2", { exact: true }).waitFor()
  await assertLogoAlignment(sample, "right")
  const [aligned] = await listLetterheadVersions(pool, scope, letterheadId)
  assert.equal(aligned.logoSha256, version.logoSha256)
  assert.equal(aligned.logoAlignment, "right")

  await editor.goto(contract + "/settings")
  await editor.getByLabel("Letterhead", { exact: true }).selectOption(letterheadId + ":2")
  await button(editor, "Preview layout").click()
  await assertLogoAlignment(editor.frameLocator('iframe[title="Contract layout preview"]'), "right")
  await button(editor, "Apply layout").click()
  await editor.waitForURL(contract)
  const positioned = await readContract(pool, scope)
  assert.equal(positioned.letterhead.logoSha256, version.logoSha256)
  assert.equal(positioned.letterhead.logoAlignment, "right")
  assert.deepEqual(await wordImage(editor, button(editor, "Download DOCX draft"), undefined, "right"), asset.png)
  const positionedSnapshot = await nameContractSnapshot(pool, scope, {
    id: randomUUID(), revision: positioned.revision, name: "Right-aligned logo snapshot",
  })
  assert(positionedSnapshot)
  const positionedPrint = contract + "/versions/" + positionedSnapshot.id + "/print/content"

  const replacement = new PNG({ width: 80, height: 24 })
  for (let index = 0; index < replacement.data.length; index += 4) {
    replacement.data.set([120, 45, 50, 255], index)
  }
  await placement.selectOption("left")
  await upload.setInputFiles({ ...file, buffer: PNG.sync.write(replacement) })
  await imageIn(sample)
  await button(owner, "Save new version").click()
  await owner.getByText("Synthetic company logo layout · Version 3", { exact: true }).waitFor()
  const [swapped] = await listLetterheadVersions(pool, scope, letterheadId)
  assert.notEqual(swapped.logoSha256, version.logoSha256)
  assert.equal(swapped.logoAlignment, "left")
  const replacementAsset = await readLetterheadLogo(pool, scope, swapped.logoSha256)
  assert(replacementAsset)
  assert.deepEqual(PNG.sync.read(replacementAsset.png).data, replacement.data)

  await button(owner, "Remove logo").click()
  await sample.getByRole("img", { name: "Company logo", exact: true }).waitFor({ state: "hidden" })
  await button(owner, "Save new version").click()
  await owner.getByText("Synthetic company logo layout · Version 4", { exact: true }).waitFor()
  assert.equal((await listLetterheadVersions(pool, scope, letterheadId))[0].logoSha256, null)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  const archived = await editor.request.get(logoUrl)
  assert.equal(archived.status(), 200)
  assert.equal(archived.headers()["cache-control"], "private, no-store")
  assert.deepEqual(await archived.body(), asset.png)
  await editor.emulateMedia({ media: "print" })
  await editor.goto(positionedPrint)
  await assertLogoAlignment(editor, "right")
  const positionedPdf = await editor.pdf({ preferCSSPageSize: true, printBackground: true })
  assert.match(positionedPdf.toString("latin1"), /\/Subtype\s*\/Image\b/)
  if (process.env.CROSSCLAUSE_POSITIONED_LOGO_PDF) await writeFile(process.env.CROSSCLAUSE_POSITIONED_LOGO_PDF, positionedPdf)
  await editor.goto(print + "/content")
  await assertLogoAlignment(editor, "left")
  await editor.emulateMedia({ media: null })
  const pdf = await editor.pdf({ preferCSSPageSize: true, printBackground: true })
  assert.match(pdf.toString("latin1"), /\/Subtype\s*\/Image\b/)
  if (process.env.CROSSCLAUSE_LOGO_PDF) await writeFile(process.env.CROSSCLAUSE_LOGO_PDF, pdf)
  await editor.goto(print)
  const archivedPrint = editor.frameLocator('iframe[title="Printable contract"]')
  await imageIn(archivedPrint)
  await archivedPrint.getByText("Draft", { exact: true }).waitFor()
  assert.deepEqual(await wordImage(editor, editor.getByRole("link", { name: "Download Word draft", exact: true }),
    process.env.CROSSCLAUSE_LOGO_WORD), asset.png)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
