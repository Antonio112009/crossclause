// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { writeFile, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseInsertCommands } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (root, name) => root.getByRole("button", { name, exact: true })
const pageCount = pdf => [...pdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for manual breaks"))
  assert(await createContract(pool, scope, "Synthetic manual page break agreement"))
  const { draft } = await readContract(pool, scope)
  const clause = draft.order[0]
  draft.clauses[clause].content = [
    { type: "paragraph", content: [{ type: "text", text: "The first passage remains on the first page." }] },
    { type: "paragraph", content: [{ type: "text", text: "The second passage opens the next page." }] },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const baseline = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Before the break" })
  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract)
  const first = page.getByTestId("canvas").getByText("The first passage remains on the first page.", { exact: true })
  await first.click()
  await chooseInsertCommands(page)
  await page.getByRole("textbox", { name: "Search insertion commands", exact: true }).fill("page-break")
  await page.getByRole("textbox", { name: "Search insertion commands", exact: true }).press("Enter")
  const breakNode = page.getByTestId("canvas").getByRole("separator", { name: "Page break", exact: true })
  await breakNode.waitFor()
  assert.equal(await breakNode.evaluate(node => node.previousElementSibling.textContent), "The first passage remains on the first page.")
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const fixed = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "With the break" })
  assert(fixed)
  assert.deepEqual((await readContract(pool, scope, 3)).draft.clauses[clause].content.map(block => block.type),
    ["paragraph", "pageBreak", "paragraph"])
  const print = await context.newPage()
  await print.goto(contract + "/versions/" + baseline.id + "/print/content")
  assert.equal(pageCount(await print.pdf({ preferCSSPageSize: true })), 1)
  await print.goto(contract + "/versions/" + fixed.id + "/print/content")
  await print.getByText("Page break", { exact: true }).waitFor()
  await print.emulateMedia({ media: "print" })
  await print.getByText("Page break", { exact: true }).waitFor({ state: "hidden" })
  const pdf = await print.pdf({ preferCSSPageSize: true })
  assert.equal(pageCount(pdf), 2)

  const docx = await page.request.get(contract + "/versions/" + fixed.id + "/print/word")
  assert.equal(docx.status(), 200)
  const directory = await mkdtemp(join(tmpdir(), "crossclause-page-break-"))
  try {
    const file = join(directory, "fixture.docx")
    await writeFile(file, await docx.body())
    const word = execFileSync("unzip", ["-p", file, "word/document.xml"], { encoding: "utf8" })
    const pageBreak = word.match(/<w:br[^>]*w:type="page"[^>]*\/>/)
    assert(pageBreak)
    assert(word.indexOf("The first passage") < pageBreak.index && pageBreak.index < word.indexOf("The second passage"))
    assert(!word.includes(">Page break<"))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }

  await button(page, "Undo").click()
  await breakNode.waitFor({ state: "hidden" })
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  assert.deepEqual((await readContract(pool, scope)).draft.clauses[clause].content.map(block => block.type), ["paragraph", "paragraph"])
  assert((await readContract(pool, scope, 3)).draft.clauses[clause].content.some(block => block.type === "pageBreak"))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
