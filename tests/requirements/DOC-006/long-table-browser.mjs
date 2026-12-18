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
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const copies = process.env.CROSSCLAUSE_TABLE_EXPORT_FIXTURES
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const temporary = await mkdtemp(join(tmpdir(), "crossclause-long-table-"))
const entries = Array.from({ length: 60 }, (_, index) => "Evidence entry " + String(index + 1).padStart(2, "0"))
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const cell = (type, ...paragraphs) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: paragraphs.map(paragraph) })

try {
  const page = await browser.newPage()
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Long table export fixture"))
  assert(await createContract(pool, scope, "Synthetic equipment delivery agreement"))
  const { draft } = await readContract(pool, scope)
  draft.clauses[draft.order[0]].content = [
    paragraph("Keep the inspection evidence listed below."),
    { type: "table", content: [
      { type: "tableRow", content: [cell("tableHeader", "Inspection record"), cell("tableHeader", "Responsibility")] },
      { type: "tableRow", content: [cell("tableCell", ...entries), cell("tableCell", "Supplier to retain the entries.")] },
    ] },
    paragraph("This confirms the end of the inspection schedule."),
  ]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Inspection schedule" })
  assert(snapshot)

  const print = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}/versions/${snapshot.id}/print`
  const rendered = await page.goto(print + "/content")
  assert.equal(rendered.status(), 200)
  assert.equal(await page.getByRole("table").getByRole("columnheader").count(), 2)
  const paragraphs = page.locator("tbody tr > td:first-child > p")
  assert.deepEqual(await paragraphs.allTextContents(), entries)
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  assert([...pdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length > 1)

  const word = await page.request.get(print + "/word")
  assert.equal(word.status(), 200)
  assert.equal(word.headers()["content-disposition"], 'attachment; filename="crossclause-draft-revision-2.docx"')
  const wordFile = join(temporary, "inspection.docx")
  const wordBytes = await word.body()
  await writeFile(wordFile, wordBytes)
  const xml = execFileSync("unzip", ["-p", wordFile, "word/document.xml"], { encoding: "utf8" })
  const table = xml.match(/<w:tbl>.*?<\/w:tbl>/s)?.[0]
  assert(table?.includes("<w:tblHeader"))
  assert.equal([...table.matchAll(/<w:tr>/g)].length, 2)
  const longRow = table.slice(table.lastIndexOf("<w:tr>"))
  assert.deepEqual([...longRow.matchAll(/Evidence entry \d{2}/g)].map(match => match[0]), entries)
  assert(longRow.includes("Supplier to retain the entries."))
  assert(!longRow.includes("<w:cantSplit"))
  if (copies) {
    await writeFile(join(copies, "inspection.docx"), wordBytes)
    await writeFile(join(copies, "inspection-chromium.pdf"), pdf)
  }
} finally {
  await Promise.all([browser.close(), pool.end(), rm(temporary, { recursive: true, force: true })])
}
