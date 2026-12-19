// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { setProjectArchived } from "../../../src/server/projects.ts"
import { readOrganisationTwoFactor, updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const exportComparison = process.env.CROSSCLAUSE_EXPORT_COMPARISON_DIR
const browser = exportComparison ? await chromium.launch({ channel: "chromium" }) : await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, editor, reader, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  await owner.getByLabel("Project name").fill("Export fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Export fixture project", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  await owner.goto(project + "/people")
  const colleague = { email: "editor@example.test", name: "Fixture Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const observer = { email: "reader@example.test", name: "Fixture Reader", role: "reader", password }
  await registerColleague(owner, reader, observer)
  await enrolFirstSession(reader, { origin, ...observer })
  const policyScope = { organisationId, actorId }
  const policy = await readOrganisationTwoFactor(pool, policyScope)
  assert(policy)
  if (policy.required) assert(await updateOrganisationTwoFactor(pool, policyScope, policy.version, false))
  const reviewerAccount = { email: "reviewer@example.test", name: "Fixture Reviewer", role: "reviewer", password }
  await registerColleague(owner, reviewer, reviewerAccount)
  await reviewer.getByLabel("Email", { exact: true }).fill(reviewerAccount.email)
  await reviewer.getByLabel("Password", { exact: true }).fill(password)
  await button(reviewer, "Sign in").click()
  await reviewer.getByRole("link", { name: "Set up later", exact: true }).click()
  await reviewer.waitForURL(origin + "/workspace")

  const scope = { organisationId, projectId, contractId: randomUUID(), actorId }
  const url = project + "/contracts/" + scope.contractId
  assert(await createContract(pool, scope, "Synthetic staging agreement", undefined, { code: "SC", customName: null }))
  const initial = await readContract(pool, scope)
  const [clause] = initial.draft.order
  const draft = structuredClone(initial.draft)
  const schedule = "clause-" + randomUUID()
  const footnote = "Retain the invoice statement with the signed schedule."
  draft.order.push(schedule)
  draft.clauses[schedule] = { type: "doc", attrs: { title: "Invoice evidence" },
    content: [{ type: "paragraph", content: [{ type: "text", text: "Send evidence with each invoice." }] }] }
  draft.clauses[clause].attrs.title = "Fees [draft](fixture)"
  draft.clauses[clause].content[0].content = [
    { type: "text", text: "See the provision at " },
    { type: "reference", attrs: { target: "clause-" + randomUUID() } },
    { type: "text", text: " and the evidence in " },
    { type: "reference", attrs: { target: schedule } },
    { type: "footnote", attrs: { text: footnote } },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Scope <review>" })
  assert(snapshot)
  assert(await createClauseNote(pool, scope, {
    id: randomUUID(), revision: 2, clause, reason: "client", body: "Private synthetic note.",
  }))
  const head = structuredClone(draft)
  head.clauses[clause].attrs.title = "Live draft changes"
  head.clauses[clause].content[0].content = [{ type: "text", text: "Live draft only." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: head })).status, "saved")

  await owner.goto(url + "/versions")
  await owner.getByRole("link", { name: "Check integrity of snapshot Scope <review>", exact: true }).click()
  await owner.getByRole("heading", { name: "Integrity check", exact: true }).waitFor()
  await owner.getByText("Governing law · Scotland", { exact: true }).waitFor()
  const link = owner.getByRole("link", { name: "Download Markdown report", exact: true })
  const endpoint = new URL(await link.getAttribute("href"), origin).href
  const [download] = await Promise.all([owner.waitForEvent("download"), link.click()])
  assert.equal(download.suggestedFilename(), "crossclause-integrity-revision-2.md")
  const report = await readFile(await download.path(), "utf8")
  assert(report.includes("Internal review · Draft snapshot"))
  assert(report.includes("Scope \\<review\\>"))
  assert(report.includes("Snapshot ID: " + snapshot.id))
  assert(report.includes("Governing law: Scotland"))
  assert(report.includes("Integrity rules version: 3"))
  assert(report.includes("1 unresolved internal reference · [1. Fees \\[draft\\]\\(fixture\\)]("))
  assert(report.includes(url + "?revision=2&clause=" + clause))
  assert(report.includes("## Decisions") && report.includes("## Coverage gaps"))
  assert(!report.includes("Private synthetic note") && !report.includes("Live draft changes") && !report.includes("revision=3"))

  const allowed = await editor.request.get(endpoint)
  assert.equal(allowed.status(), 200)
  assert.match(allowed.headers()["content-type"], /^text\/markdown; charset=utf-8$/)
  assert.equal(allowed.headers()["cache-control"], "private, no-store")
  assert.equal(await allowed.text(), report)
  assert.equal((await reader.request.get(endpoint)).status(), 404)
  await reviewer.goto(url + "/checks?snapshot=" + snapshot.id)
  await reviewer.getByRole("heading", { name: "Integrity check", exact: true }).waitFor()
  assert.equal(await reviewer.getByRole("link", { name: "Download Markdown report", exact: true }).count(), 0)
  const reviewerDownload = await reviewer.request.get(endpoint)
  assert.equal(reviewerDownload.status(), 404)
  assert.equal(reviewerDownload.headers()["content-disposition"], undefined)
  assert.deepEqual(await reviewerDownload.json(), { error: "not_found" })
  assert.equal((await owner.request.get(endpoint + "&snapshot=" + randomUUID())).status(), 404)
  const guest = await browser.newPage()
  assert.equal((await guest.request.get(endpoint)).status(), 401)

  const printUrl = url + "/versions/" + snapshot.id + "/print"
  await owner.goto(printUrl)
  const printable = owner.frameLocator('iframe[title="Printable contract"]')
  await printable.getByText(footnote, { exact: true }).waitFor()
  await printable.getByRole("link", { name: "Clause 2", exact: true }).waitFor()
  const wordLink = owner.getByRole("link", { name: "Download Word draft", exact: true })
  const wordEndpoint = new URL(await wordLink.getAttribute("href"), origin).href
  const [word] = await Promise.all([owner.waitForEvent("download"), wordLink.click()])
  assert.equal(word.suggestedFilename(), "crossclause-draft-revision-2.docx")
  if (process.env.CROSSCLAUSE_WORD_FIXTURE_FILE) await word.saveAs(process.env.CROSSCLAUSE_WORD_FIXTURE_FILE)
  const file = await word.path()
  const readPart = part => execFileSync("unzip", ["-p", file, part], { encoding: "utf8" })
  const document = readPart("word/document.xml")
  const footnotes = readPart("word/footnotes.xml")
  const metadata = readPart("docProps/core.xml")
  const bookmark = "cc_" + schedule.slice(7).replaceAll("-", "")
  assert(document.includes("Send evidence with each invoice.") && document.includes("Unresolved reference"))
  assert(document.includes('w:anchor="' + bookmark + '"') && document.includes('w:name="' + bookmark + '"'))
  assert(document.includes("Clause 2") && document.includes("w:footnoteReference"))
  assert(footnotes.includes(footnote))
  assert(![document, footnotes, metadata].some(part => part.includes("Private synthetic note") ||
    part.includes("Live draft changes") || part.includes("Scope &lt;review&gt;")))
  const wordAllowed = await editor.request.get(wordEndpoint)
  assert.equal(wordAllowed.status(), 200)
  assert.equal(wordAllowed.headers()["cache-control"], "private, no-store")
  assert.equal((await reader.request.get(wordEndpoint)).status(), 404)

  if (exportComparison) {
    await word.saveAs(join(exportComparison, "client.docx"))
    const [download] = await Promise.all([
      owner.waitForEvent("download"), button(owner, "Download PDF draft").click(),
    ])
    assert.equal(download.suggestedFilename(), "crossclause-draft-revision-2.pdf")
    await download.saveAs(join(exportComparison, "client-download.pdf"))
    await button(owner, "Show PDF pages").click()
    const pages = owner.locator('iframe[title="Paginated contract"]')
    await pages.waitFor()
    const previewUrl = await owner.getByRole("link", { name: "Open PDF in a new tab", exact: true }).getAttribute("href")
    assert.match(previewUrl, /^blob:/)
    const previewPdf = Buffer.from(await owner.evaluate(async url => (
      [...new Uint8Array(await (await fetch(url)).arrayBuffer())]
    ), previewUrl))
    await writeFile(join(exportComparison, "client-preview.pdf"), previewPdf)
  }

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await editor.goto(url + "/checks?snapshot=" + snapshot.id)
  await editor.getByRole("link", { name: "Download Markdown report", exact: true }).waitFor()
  const archived = await editor.request.get(endpoint)
  assert.equal(archived.status(), 200)
  assert.equal(await archived.text(), report)
  assert.equal((await reviewer.request.get(endpoint)).status(), 404)
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")

  await owner.goto(project + "/people")
  await button(owner, "Remove access for Fixture Editor").click()
  await button(owner, "Remove access for Fixture Editor").waitFor({ state: "hidden" })
  const revoked = await editor.request.get(endpoint)
  assert.equal(revoked.status(), 404)
  assert.deepEqual(await revoked.json(), { error: "not_found" })
  assert.equal(revoked.headers()["content-disposition"], undefined)
  assert.equal((await editor.request.get(wordEndpoint)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
