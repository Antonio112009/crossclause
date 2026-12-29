// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { Pool } from "pg"
import { chromium } from "playwright"
import { PNG } from "pngjs"
import { addClause } from "../../../src/lib/contract.ts"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { saveLetterhead } from "../../../src/server/letterheads.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const files = await mkdtemp(join(tmpdir(), "crossclause-branded-"))
const copies = process.env.CROSSCLAUSE_BRANDED_COPIES
const text = value => ({ type: "text", text: value })
const paragraph = (...content) => ({ type: "paragraph", ...(content.length && { content }) })
const cell = value => ({ type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [value ? paragraph(text(value)) : paragraph()] })
const signingFields = ["For and on behalf of", "Name", "Signature", "Date"]

async function readPages(pdf) {
  const loading = getDocument({ data: new Uint8Array(pdf), verbosity: 0 })
  const document = await loading.promise
  const pages = []
  for (let number = 1; number <= document.numPages; number++) {
    const content = await (await document.getPage(number)).getTextContent()
    pages.push(content.items.map(item => item.str + (item.hasEOL ? " " : "")).join("").replace(/\s+/g, " "))
  }
  await loading.destroy()
  return pages
}

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test",
    password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  const title = "Synthetic branded agreement"
  assert(await createProject(pool, scope, scope.projectId, "Branded documents"))
  assert(await createContract(pool, scope, title))

  const letterhead = randomUUID()
  const layout = { ...plainLetterhead, name: "Branded layout", heading: "Example Drafting Studio", cover: true, contents: true,
    footer: "Example studio footer", runningHeader: "Example running header", watermark: "confidential" }
  const pixels = new PNG({ width: 16, height: 8 })
  pixels.data.fill(255)
  const logo = new File([PNG.sync.write(pixels)], "example-studio.png", { type: "image/png" })
  assert.equal(await saveLetterhead(pool, scope, { id: letterhead, base: 0, requestId: randomUUID(), details: layout, logo }), "saved")
  assert.equal((await changeContractLetterhead(pool, scope, { requestId: randomUUID(), base: 1,
    selection: { id: letterhead, version: 1 } })).revision, 2)

  const initial = (await readContract(pool, scope)).draft
  const [scopeClause] = initial.order
  const payment = "clause-" + randomUUID()
  const signing = "clause-" + randomUUID()
  const draft = addClause(addClause(initial, scopeClause, payment, "Payment"), payment, signing, "Signatures")
  const filler = "The parties record each completed stage in writing. "
  draft.clauses[scopeClause].attrs.title = "Scope"
  draft.clauses[scopeClause].content = [
    paragraph(text("Fees are due under "), { type: "reference", attrs: { target: payment } }, text(".")),
    ...Array.from({ length: 12 }, () => paragraph(text(filler.repeat(14).trim()))),
  ]
  draft.clauses[payment].content = [paragraph(text("The client pays each approved invoice."))]
  draft.clauses[signing].content = [paragraph(text("Signed by the parties.")),
    { type: "table", content: signingFields.map(field => ({ type: "tableRow",
      content: [cell(field), cell(field === signingFields[0] ? "Example Signing Company" : "")] })) }, paragraph()]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).revision, 3)
  const before = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "Before the new section" })

  const confidentiality = "clause-" + randomUUID()
  const longer = addClause(draft, scopeClause, confidentiality, "Confidentiality")
  // More than a page of text, so the total grows whichever serif font the system has.
  longer.clauses[confidentiality].content = Array.from({ length: 12 }, () => paragraph(text(filler.repeat(14).trim())))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 3, draft: longer })).revision, 4)
  const after = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "After the new section" })
  assert(before && after)

  const print = snapshot => `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}/versions/${snapshot.id}/print`
  const anchor = id => "cc_" + id.slice(7).replaceAll("-", "")

  async function check(snapshot, label, headings, reference) {
    const titles = headings.map(([, heading]) => heading)
    await page.goto(print(snapshot) + "/content")
    const contents = page.getByRole("navigation", { name: "Contents", exact: true }).getByRole("link")
    assert.deepEqual(await contents.allTextContents(), titles)
    assert.deepEqual(await page.locator("section[id^='clause-'] > h2").allTextContents(), titles)
    assert.equal(await page.getByRole("link", { name: reference, exact: true }).getAttribute("href"), "#clause-" + payment)
    await page.getByRole("img", { name: "Company logo", exact: true }).evaluate(image => image.decode())
    await page.getByText("Draft", { exact: true }).waitFor()
    assert.deepEqual(await page.getByRole("table").locator("tr > td:first-child").allTextContents(), signingFields)

    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
    if (copies) await writeFile(join(copies, label + ".pdf"), pdf)
    const pages = await readPages(pdf)
    for (const [index, content] of pages.entries()) {
      assert(content.includes(`${index + 1} / ${pages.length}`), `${label} page ${index + 1}: ${content.slice(0, 200)}`)
      assert(content.includes(layout.footer))
      assert.match(content, /CONFIDENTIAL/i)
      assert.equal(content.includes(layout.runningHeader), index > 0)
    }
    assert(pages[0].includes(title) && pages[0].includes(layout.heading) && pages[0].includes("Draft"))
    assert(!pages[0].includes(titles[0]))
    assert(pages[1].includes("Contents"))
    const body = pages.slice(1).join(" ")
    assert(body.includes("Fees are due under " + reference + "."))
    for (const heading of titles) assert.equal(body.split(heading).length - 1, 2, heading)
    for (const value of [...signingFields, "Example Signing Company"]) assert(body.includes(value), value)

    const word = await page.request.get(print(snapshot) + "/word")
    assert.equal(word.status(), 200)
    const file = join(copies ?? files, label + ".docx")
    await writeFile(file, await word.body())
    const part = name => execFileSync("unzip", ["-p", file, name], { encoding: "utf8" })
    const document = part("word/document.xml")
    const links = [...document.matchAll(/<w:hyperlink[^>]*\sw:anchor="([^"]+)"[^>]*>.*?<w:t[^>]*>([^<]+)<\/w:t>.*?<\/w:hyperlink>/g)]
      .map(([, target, value]) => [target, value])
    assert.deepEqual(links, [...headings.map(([id, heading]) => [anchor(id), heading]), [anchor(payment), reference]])
    for (const [id] of headings) assert(document.includes(`w:name="${anchor(id)}"`))
    for (const value of [title, layout.heading, ...signingFields, "Example Signing Company"]) assert(document.includes(value), value)
    const names = execFileSync("unzip", ["-Z1", file], { encoding: "utf8" }).split("\n")
    assert(names.some(name => /^word\/media\/.+\.png$/.test(name)))
    const repeated = pattern => names.filter(name => pattern.test(name)).map(part)
    const headers = repeated(/^word\/header\d+\.xml$/)
    assert(headers.length && headers.every(header => header.includes("CONFIDENTIAL")))
    assert(headers.some(header => header.includes(layout.runningHeader)))
    const footers = repeated(/^word\/footer\d+\.xml$/)
    assert(footers.length && footers.every(footer => footer.includes(layout.footer) && footer.includes("NUMPAGES")))
    return pages
  }

  const originalHeadings = [[scopeClause, "1. Scope"], [payment, "2. Payment"], [signing, "3. Signatures"]]
  const original = await check(before, "before", originalHeadings, "Clause 2")
  const extended = await check(after, "after",
    [[scopeClause, "1. Scope"], [confidentiality, "2. Confidentiality"], [payment, "3. Payment"], [signing, "4. Signatures"]], "Clause 3")
  assert(original.length > 2)
  assert(extended.length > original.length)
  // The earlier version keeps its own numbering and page total.
  assert.deepEqual(await check(before, "before-again", originalHeadings, "Clause 2"), original)
} finally {
  await Promise.all([browser.close(), pool.end(), rm(files, { recursive: true, force: true })])
}
