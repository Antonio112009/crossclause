// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listLetterheadVersions, saveLetterhead } from "../../../src/server/letterheads.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const fontFolder = process.env.CROSSCLAUSE_TYPOGRAPHY_EXPORT_DIR
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const files = await mkdtemp(join(tmpdir(), "crossclause-typography-"))
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const pointValue = (locator, property) => locator.evaluate((element, key) =>
  parseFloat(getComputedStyle(element).getPropertyValue(key)) * 0.75, property)
const approximately = (actual, expected) => assert(Math.abs(actual - expected) < 0.02, `${actual} pt differs from ${expected} pt`)
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const footnote = "Keep inspection evidence."

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test",
    password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  await owner.getByRole("link", { name: "Letterheads", exact: true }).click()
  const name = "Synthetic list and footnote layout"
  await owner.getByLabel("Letterhead name", { exact: true }).fill(name)
  await owner.getByLabel("Add a contents list", { exact: true }).check()
  await button(owner, "Create letterhead").click()
  await owner.getByText(name + " · Version 1", { exact: true }).waitFor()
  const id = new URL(owner.url()).searchParams.get("letterhead")
  assert(id)
  const listSelect = owner.getByLabel("List indentation", { exact: true })
  const noteSelect = owner.getByLabel("Footnote text size", { exact: true })
  const sample = owner.frameLocator('iframe[title="Sample contract layout"]')
  async function sampleTypography(list, font) {
    await sample.getByText("Include the agreed delivery dates.", { exact: true }).waitFor()
    approximately(await pointValue(sample.locator("#clause-payment > ul"), "padding-inline-start"), list)
    approximately(await pointValue(sample.getByText("An example client-facing footnote.", { exact: true }), "font-size"), font)
  }

  await sampleTypography(18, 10)
  await listSelect.selectOption("24")
  await noteSelect.selectOption("12")
  await sampleTypography(24, 12)
  await button(owner, "Undo last change").click()
  assert.equal(await noteSelect.inputValue(), "")
  await sampleTypography(24, 10)
  await button(owner, "Reset").click()
  assert.equal(await listSelect.inputValue(), "18")
  assert.equal(await noteSelect.inputValue(), "")
  await sampleTypography(18, 10)
  assert(await button(owner, "Save new version").isDisabled())

  await listSelect.selectOption("24")
  await noteSelect.selectOption("12")
  await button(owner, "Save new version").click()
  await owner.getByText(name + " · Version 2", { exact: true }).waitFor()
  await sampleTypography(24, 12)
  const stored = await listLetterheadVersions(pool, scope, id)
  assert.deepEqual(stored.map(item => [item.version, item.listIndent, item.footnoteFontSize]), [[2, 24, 12], [1, 18, null]])
  assert.equal(await saveLetterhead(pool, scope, { id, base: 2, requestId: randomUUID(), details: stored[0] }), "unchanged")
  const earlier = owner.getByRole("link", { name: "Version 1", exact: true })
  await earlier.click()
  await earlier.and(owner.locator('[aria-current="page"]')).waitFor()
  await listSelect.and(owner.locator("select:disabled")).waitFor()
  await sampleTypography(18, 10)
  assert(await listSelect.isDisabled())
  assert(await noteSelect.isDisabled())

  assert(await createProject(pool, scope, scope.projectId, "Typography fixture project"))
  assert(await createContract(pool, scope, "Synthetic typography agreement"))
  const { draft } = await readContract(pool, scope)
  const first = draft.order[0]
  draft.clauses[first].content = [
    { type: "orderedList", attrs: { start: 3, type: "a" }, content: [{ type: "listItem", content: [
      paragraph("Record the agreed delivery dates."),
      { type: "bulletList", content: [{ type: "listItem", content: [paragraph("Keep the delivery calendar.")] }] },
    ] }] },
    { type: "paragraph", content: [
      { type: "text", text: "Confirm inspection before payment." }, { type: "footnote", attrs: { text: footnote } },
    ] },
  ]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  const href = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`

  async function pin(version, base) {
    const saved = await changeContractLetterhead(pool, scope, { base, requestId: randomUUID(), selection: { id, version } })
    assert.equal(saved.status, "saved")
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: saved.revision, name: "Layout " + version })
    assert(snapshot)
    return href + "/versions/" + snapshot.id + "/print"
  }

  const original = await pin(1, 2)
  const revised = await pin(2, 3)
  const prior = await readContract(pool, scope, 3)
  const current = await readContract(pool, scope, 4)
  assert.deepEqual(prior.draft, current.draft)
  assert.equal(prior.letterhead.footnoteFontSize, undefined)
  assert.equal(prior.letterhead.listIndent, undefined)
  assert.equal(current.letterhead.footnoteFontSize, 12)
  assert.equal(current.letterhead.listIndent, 24)

  await owner.emulateMedia({ media: "print" })
  for (const [label, url, list, font, halfPoints] of [["default", original, 18, 10, 19], ["styled", revised, 24, 12, 24]]) {
    await owner.goto(url + "/content")
    await owner.getByText(footnote, { exact: true }).waitFor()
    const clause = owner.locator(`[id="clause-${first}"]`)
    const ordered = clause.locator("ol")
    assert.equal(await ordered.getAttribute("start"), "3")
    assert.equal(await ordered.getAttribute("type"), "a")
    approximately(await pointValue(ordered, "padding-inline-start"), list)
    approximately(await pointValue(ordered.locator("ul"), "padding-inline-start"), list)
    approximately(await pointValue(owner.locator(".client-contents ul"), "padding-inline-start"), 0)
    approximately(await pointValue(owner.locator(".footnotes ol"), "padding-inline-start"), 18)
    approximately(await pointValue(owner.getByText(footnote, { exact: true }), "font-size"), font)
    const pdf = await owner.pdf({ preferCSSPageSize: true, printBackground: true })
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-")
    const response = await owner.request.get(url + "/word")
    assert.equal(response.status(), 200)
    const word = await response.body()
    const file = join(files, label + ".docx")
    await writeFile(file, word)
    const xml = part => execFileSync("unzip", ["-p", file, "word/" + part + ".xml"], { encoding: "utf8" })
    const numbering = xml("numbering")
    assert(numbering.includes('<w:start w:val="3"'))
    assert(numbering.includes('<w:numFmt w:val="lowerLetter"'))
    assert(numbering.includes('<w:numFmt w:val="bullet"'))
    assert(numbering.includes(`w:left="${list * 20}" w:hanging="210"`))
    assert(numbering.includes(`w:left="${list * 40}" w:hanging="210"`))
    const note = xml("footnotes")
    assert(note.includes(`<w:sz w:val="${halfPoints}"/>`))
    assert(note.includes(footnote))
    if (fontFolder) await Promise.all([
      writeFile(join(fontFolder, label + ".pdf"), pdf),
      writeFile(join(fontFolder, label + ".docx"), word),
    ])
  }
} finally {
  await Promise.all([browser.close(), pool.end(), rm(files, { recursive: true, force: true })])
}
