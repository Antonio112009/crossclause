// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { writeFile } from "node:fs/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract, duplicateContractSnapshot, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listLetterheadVersions, saveLetterhead } from "../../../src/server/letterheads.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const pageCount = pdf => [...pdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  await page.goto(workspace + "/letterheads")
  const select = page.getByLabel("Watermark", { exact: true })
  const sample = page.frameLocator('iframe[title="Sample contract layout"]')
  const sampleWatermark = sample.locator(".client-watermark")
  assert.equal(await select.inputValue(), "none")
  assert.equal(await sampleWatermark.count(), 0)
  await select.selectOption("draft")
  await sampleWatermark.getByText("Draft", { exact: true }).waitFor()
  await button(page, "Undo last change").click()
  assert.equal(await select.inputValue(), "none")
  await sampleWatermark.waitFor({ state: "hidden" })
  await page.getByLabel("Letterhead name", { exact: true }).fill("Synthetic watermarks")
  await select.selectOption("confidential")
  await sampleWatermark.getByText("Confidential", { exact: true }).waitFor()
  await button(page, "Create letterhead").click()
  await page.waitForURL(url => url.searchParams.has("letterhead"))
  const letterheadId = new URL(page.url()).searchParams.get("letterhead")
  assert(letterheadId)
  assert.equal((await listLetterheadVersions(pool, scope, letterheadId))[0].watermark, "confidential")
  assert.equal(await saveLetterhead(pool, scope, { id: letterheadId, base: 1, requestId: randomUUID(),
    details: { ...plainLetterhead, name: "Synthetic watermarks", watermark: "custom" } }), "unavailable")

  assert(await createProject(pool, scope, scope.projectId, "Synthetic watermark project"))
  assert(await createContract(pool, scope, "Synthetic watermark agreement"))
  const { draft } = await readContract(pool, scope)
  draft.clauses[draft.order[0]].content = [
    { type: "paragraph", content: [{ type: "text", text: "The first page contains the agreed services." }] },
    { type: "pageBreak" },
    { type: "paragraph", content: [{ type: "text", text: "The second page contains the agreed dates." }] },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert.equal((await changeContractLetterhead(pool, scope, {
    requestId: randomUUID(), base: 2, selection: { id: letterheadId, version: 1 },
  })).revision, 3)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Confidential snapshot" })
  assert(snapshot)

  await select.selectOption("none")
  await sampleWatermark.waitFor({ state: "hidden" })
  await button(page, "Save new version").click()
  await page.getByText("Synthetic watermarks · Version 2", { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).letterhead.watermark, "confidential")
  assert.equal((await changeContractLetterhead(pool, scope, {
    requestId: randomUUID(), base: 3, selection: { id: letterheadId, version: 2 },
  })).revision, 4)
  assert.equal((await readContract(pool, scope)).letterhead.watermark, undefined)
  assert.deepEqual((await readContract(pool, scope)).draft, draft)
  const plain = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Clean updated layout" })
  assert(plain)

  const copyId = randomUUID()
  assert(await duplicateContractSnapshot(pool, scope, { snapshotId: snapshot.id, copyId, title: "Synthetic branded copy" }))
  assert.equal((await readContract(pool, { ...scope, contractId: copyId })).letterhead.watermark, "confidential")

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const print = snap => contract + "/versions/" + snap.id + "/print"
  await page.goto(print(snapshot) + "/content")
  const stamp = page.locator("p.client-watermark")
  await stamp.getByText("Confidential", { exact: true }).waitFor()
  await page.getByText("Draft", { exact: true }).waitFor()
  await page.getByText("The second page contains the agreed dates.", { exact: true }).waitFor()
  const rendering = await stamp.evaluate(node => ({ position: getComputedStyle(node).position, pointerEvents: getComputedStyle(node).pointerEvents }))
  assert.deepEqual(rendering, { position: "fixed", pointerEvents: "none" })
  assert.equal(await stamp.locator("span").evaluate(node => getComputedStyle(node).color), "rgb(135, 145, 159)")
  const markedPdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  assert.equal(pageCount(markedPdf), 2)
  if (process.env.CROSSCLAUSE_WATERMARK_PDF) await writeFile(process.env.CROSSCLAUSE_WATERMARK_PDF, markedPdf)

  await page.goto(print(plain) + "/content")
  assert.equal(await stamp.count(), 0)
  await page.getByText("Draft", { exact: true }).waitFor()
  assert.equal(pageCount(await page.pdf({ preferCSSPageSize: true, printBackground: true })), 2)

  await page.goto(print(snapshot))
  const word = page.getByRole("link", { name: "Download Word draft", exact: true })
  const [download] = await Promise.all([page.waitForEvent("download"), word.click()])
  if (process.env.CROSSCLAUSE_WATERMARK_WORD) await download.saveAs(process.env.CROSSCLAUSE_WATERMARK_WORD)
  const filename = await download.path()
  const part = name => execFileSync("unzip", ["-p", filename, "word/" + name + ".xml"], { encoding: "utf8" })
  const header = part("header1")
  assert.match(header, /CONFIDENTIAL/)
  assert.match(header, /z-index:-251658752/)
  assert.match(header, /mso-position-vertical-relative:page/)
  assert.match(header, /w:val="87919F"/)
  assert.doesNotMatch(header, /rotation:/)
  const document = part("document")
  assert.match(document, /w:headerReference/)
  assert.match(document, /The first page contains the agreed services/)
  assert.match(document, /The second page contains the agreed dates/)
  assert.match(document, /w:type="page"/)
  assert.match(part("footer1"), /NUMPAGES/)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
