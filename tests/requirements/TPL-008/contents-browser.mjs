// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { addClause } from "../../../src/lib/contract.ts"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listLetterheadVersions, saveLetterhead } from "../../../src/server/letterheads.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const files = await mkdtemp(join(tmpdir(), "crossclause-contents-"))
const button = (page, name) => page.getByRole("button", { name, exact: true })
const contents = page => page.getByRole("navigation", { name: "Contents", exact: true })

async function assertContents(page, items) {
  const links = contents(page).getByRole("link")
  await links.first().waitFor()
  assert.deepEqual(await links.allTextContents(), items.map(([, title]) => title))
  for (const [id, title] of items) {
    assert.equal(await contents(page).getByRole("link", { name: title, exact: true }).getAttribute("href"), "#clause-" + id)
    assert.equal(await page.locator("section[id='clause-" + id + "'] > h2").innerText(), title)
  }
}

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  await page.goto(workspace + "/letterheads")
  const control = page.getByRole("checkbox", { name: "Add a contents list", exact: true })
  const sample = page.frameLocator('iframe[title="Sample contract layout"]')
  await sample.getByRole("heading", { name: "Sample services agreement", exact: true }).waitFor()
  assert.equal(await control.isChecked(), false)
  assert.equal(await contents(sample).count(), 0)
  await control.check()
  await assertContents(sample, [["services", "1. Services"], ["payment", "2. Deliverables"]])
  await button(page, "Undo last change").click()
  await contents(sample).waitFor({ state: "hidden" })
  await page.getByLabel("Letterhead name", { exact: true }).fill("Synthetic contents")
  await page.getByRole("checkbox", { name: "Add a title page", exact: true }).check()
  await control.check()
  await button(page, "Create letterhead").click()
  await page.waitForURL(url => url.searchParams.has("letterhead"))
  const id = new URL(page.url()).searchParams.get("letterhead")
  assert(id)
  assert.equal((await listLetterheadVersions(pool, scope, id))[0].contents, true)
  assert.equal(await saveLetterhead(pool, scope, { id, base: 1, requestId: randomUUID(),
    details: { ...plainLetterhead, name: "Synthetic contents", contents: "on" } }), "unavailable")

  assert(await createProject(pool, scope, scope.projectId, "Synthetic contents project"))
  assert(await createContract(pool, scope, "Synthetic contents agreement"))
  const initial = await readContract(pool, scope)
  const [intro] = initial.draft.order
  const delivery = "clause-" + randomUUID()
  const draft = addClause(initial.draft, intro, delivery, "Delivery & timing")
  assert(draft)
  draft.clauses[intro].content = [{ type: "paragraph", content: [{ type: "text", text: "Original introduction wording." }] }]
  draft.clauses[delivery].content = [{ type: "paragraph", content: [{ type: "text", text: "Original delivery wording." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert.equal((await changeContractLetterhead(pool, scope, { requestId: randomUUID(), base: 2, selection: { id, version: 1 } })).revision, 3)
  const original = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Original clause order" })
  assert(original)

  const updated = structuredClone(draft)
  updated.order.reverse()
  updated.clauses[delivery].attrs.title = "Delivery calendar"
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: updated })).revision, 4)
  const reordered = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Updated clause order" })
  assert(reordered)

  await control.uncheck()
  await contents(sample).waitFor({ state: "hidden" })
  await button(page, "Save new version").click()
  await page.getByText("Synthetic contents · Version 2", { exact: true }).waitFor()
  assert.equal((await listLetterheadVersions(pool, scope, id))[0].contents, false)
  assert.equal((await changeContractLetterhead(pool, scope, { requestId: randomUUID(), base: 4, selection: { id, version: 2 } })).revision, 5)
  const plain = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 5, name: "No contents" })
  assert(plain)
  assert.equal((await readContract(pool, scope)).letterhead.contents, undefined)

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const print = snap => contract + "/versions/" + snap.id + "/print"
  await page.goto(print(original) + "/content")
  await assertContents(page, [[intro, "1. Introduction"], [delivery, "2. Delivery & timing"]])
  const deliveryLink = contents(page).getByRole("link", { name: "2. Delivery & timing", exact: true })
  await deliveryLink.click()
  await page.waitForURL(url => url.hash === "#clause-" + delivery)
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  const pdfObjects = pdf.toString("latin1")
  assert.equal([...pdfObjects.matchAll(/\/Type\s*\/Page\b/g)].length, 2)
  for (const target of [intro, delivery]) {
    assert(pdfObjects.includes("/Dest /clause-" + target))
    assert(pdfObjects.includes("/clause-" + target + " ["))
  }
  if (process.env.CROSSCLAUSE_CONTENTS_PDF) await writeFile(process.env.CROSSCLAUSE_CONTENTS_PDF, pdf)

  await page.goto(print(reordered) + "/content")
  await assertContents(page, [[delivery, "1. Delivery calendar"], [intro, "2. Introduction"]])
  await page.goto(print(plain) + "/content")
  await page.getByRole("heading", { name: "1. Delivery calendar", exact: true }).waitFor()
  assert.equal(await contents(page).count(), 0)

  async function wordDocument(snapshot, filename) {
    await page.goto(print(snapshot))
    const link = page.getByRole("link", { name: "Download Word draft", exact: true })
    const [download] = await Promise.all([page.waitForEvent("download"), link.click()])
    await download.saveAs(filename)
    return execFileSync("unzip", ["-p", filename, "word/document.xml"], { encoding: "utf8" })
  }

  const originalWord = await wordDocument(original, process.env.CROSSCLAUSE_CONTENTS_DOCX || join(files, "original.docx"))
  const updatedWord = await wordDocument(reordered, join(files, "reordered.docx"))
  const plainWord = await wordDocument(plain, join(files, "plain.docx"))
  const anchor = id => "cc_" + id.slice(7).replaceAll("-", "")
  function assertWordContents(xml, entries) {
    assert.match(xml, /w:type="page".*>Contents</)
    const links = [...xml.matchAll(/<w:hyperlink[^>]*\sw:anchor="([^"]+)"[^>]*>.*?<w:t[^>]*>([^<]+)<\/w:t>.*?<\/w:hyperlink>/g)]
    assert.deepEqual(links.map(([, target, title]) => [target, title]), entries)
    for (const [target] of entries) assert(xml.includes(`w:name="${target}"`))
    assert.match(xml, /Original delivery wording/)
  }
  assertWordContents(originalWord, [[anchor(intro), "1. Introduction"], [anchor(delivery), "2. Delivery &amp; timing"]])
  assertWordContents(updatedWord, [[anchor(delivery), "1. Delivery calendar"], [anchor(intro), "2. Introduction"]])
  assert.doesNotMatch(plainWord, />Contents<|<w:hyperlink/)
} finally {
  await Promise.all([browser.close(), pool.end(), rm(files, { recursive: true, force: true })])
}
