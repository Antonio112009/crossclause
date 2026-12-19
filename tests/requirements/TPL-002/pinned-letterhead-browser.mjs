// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { plainLetterhead } from "../../../src/lib/letterheads.ts"
import { nameContractSnapshot, restoreContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractDraftingBrief, changeContractLetterhead, createContract, duplicateContractSnapshot, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectLetterheads, saveLetterhead } from "../../../src/server/letterheads.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const named = (draft, clause) => draft.clauses[clause].content[0]
const word = (file, part) => execFileSync("unzip", ["-p", file, "word/" + part + ".xml"], { encoding: "utf8" })

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Layout fixture project"))
  assert(await createContract(pool, scope, "Synthetic branded agreement", { id: "sow", version: 1 }, { code: "EW", customName: null }))
  const initial = await readContract(pool, scope)
  const draft = structuredClone(initial.draft)
  const [first, second] = draft.order
  const body = "The parties will agree the report format."
  named(draft, first).content = [{ type: "text", text: body }]
  named(draft, second).content = [{ type: "reference", attrs: { target: first } }]
  const written = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
  assert.equal(written.status, "saved")

  const id = randomUUID()
  const details = { ...plainLetterhead, name: "Synthetic company layout", paper: "letter", margin: 27,
    typeface: "sans", bodyFontSize: 12.5, colour: "#1e4f71", heading: "Example Studio & Partners", footer: "Fictitious footer & partners" }
  assert.equal(await saveLetterhead(pool, scope, { id, base: 0, requestId: randomUUID(), details }), "saved")
  const alternativeId = randomUUID()
  const alternative = { ...plainLetterhead, name: "Synthetic second design", heading: "Second brand heading",
    listIndent: 24, footnoteFontSize: 11.5 }
  assert.equal(await saveLetterhead(pool, scope, { id: alternativeId, base: 0, requestId: randomUUID(), details: alternative }), "saved")
  const foreign = { ...scope, organisationId: randomUUID() }
  const foreignId = randomUUID()
  assert(await createOrganisation(pool, foreign, "Separate branding company"))
  assert.equal(await saveLetterhead(pool, foreign, {
    id: foreignId, base: 0, requestId: randomUUID(), details: { ...details, name: "Foreign hidden layout" },
  }), "saved")
  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const invitee = { email: "editor@example.test", name: "Synthetic Layout Editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const access = (await listProjectAccess(pool, scope)).find(item => item.email === invitee.email)
  assert(access)
  const editorScope = { ...scope, actorId: access.id }
  assert.equal((await changeContractLetterhead(pool, editorScope, {
    base: 2, requestId: randomUUID(), selection: { id: foreignId, version: 1 },
  })).status, "unavailable")
  assert.deepEqual((await listProjectLetterheads(pool, editorScope)).map(item => item.id), [id, alternativeId])
  assert.deepEqual(await listProjectLetterheads(pool, { ...editorScope, projectId: randomUUID() }), [])

  const contract = project + "/contracts/" + scope.contractId
  await editor.goto(contract + "/settings")
  const letterhead = editor.getByLabel("Letterhead", { exact: true })
  assert.equal(await letterhead.inputValue(), "plain")
  assert.equal(await letterhead.locator("option").count(), 3)
  await button(editor, "Preview layout").click()
  const savedLayout = editor.getByRole("region", { name: "Saved layout", exact: true })
  const proposedLayout = editor.getByRole("region", { name: "Selected layout", exact: true })
  const savedFrame = editor.frameLocator('iframe[title="Saved contract layout"]')
  const preview = editor.frameLocator('iframe[title="Contract layout preview"]')
  await savedLayout.getByText("Plain layout", { exact: true }).waitFor()
  await savedFrame.getByText(body, { exact: true }).waitFor()
  assert.equal(await proposedLayout.count(), 0)
  assert.equal(await button(editor, "Apply layout").isDisabled(), true)

  await letterhead.selectOption(id + ":1")
  await proposedLayout.getByText(details.name + " · Version 1", { exact: true }).waitFor()
  await editor.getByText("Saved revision 2", { exact: true }).waitFor()
  const savedSource = new URL(await savedLayout.locator("iframe").getAttribute("src"), origin)
  const proposedSource = new URL(await proposedLayout.locator("iframe").getAttribute("src"), origin)
  assert.equal(savedSource.searchParams.get("revision"), "2")
  assert.equal(proposedSource.searchParams.get("revision"), "2")
  assert.equal(savedSource.searchParams.has("layout"), false)
  assert.equal(proposedSource.searchParams.get("layout"), id + ":1")
  assert.equal((await editor.request.get(contract + "/preview?revision=2&layout=" + foreignId + ":1")).status(), 404)

  const desktopSaved = await savedLayout.boundingBox()
  const desktopProposed = await proposedLayout.boundingBox()
  assert.equal(desktopSaved.y, desktopProposed.y)
  assert(desktopProposed.x >= desktopSaved.x + desktopSaved.width)
  await editor.setViewportSize({ width: 690, height: 900 })
  const narrowSaved = await savedLayout.boundingBox()
  const narrowProposed = await proposedLayout.boundingBox()
  assert.equal(narrowSaved.x, narrowProposed.x)
  assert(narrowProposed.y >= narrowSaved.y + narrowSaved.height)
  await editor.setViewportSize({ width: 1440, height: 900 })
  await preview.getByText(details.heading, { exact: true }).waitFor()
  await preview.getByText(details.footer, { exact: true }).waitFor()
  await preview.getByText(body, { exact: true }).waitFor()
  const previewSize = await preview.getByText(body, { exact: true }).evaluate(element => parseFloat(getComputedStyle(element).fontSize))
  assert(Math.abs(previewSize - 50 / 3) < 0.001)
  const reference = preview.getByRole("link", { name: /clause 1/i })
  assert.equal(await reference.getAttribute("href"), "#clause-" + first)
  assert.equal(await savedFrame.getByRole("link", { name: /clause 1/i }).getAttribute("href"), "#clause-" + first)
  assert.equal(await savedFrame.getByText(details.heading, { exact: true }).count(), 0)
  await button(editor, "Close layout preview").click()
  assert.equal(await savedLayout.count(), 0)
  assert.equal(await proposedLayout.count(), 0)
  assert.equal(await letterhead.inputValue(), id + ":1")
  assert.equal((await readContract(pool, scope)).revision, 2)
  await button(editor, "Apply layout").click()
  await editor.waitForURL(contract)

  const branded = await readContract(pool, scope)
  assert.equal(branded.revision, 3)
  assert.deepEqual(branded.letterhead, { ...details, id, version: 1 })
  assert.deepEqual(branded.draft, (await readContract(pool, scope, 2)).draft)
  assert.deepEqual(branded.governingLaw, { code: "EW", customName: null })
  const snapshot = await nameContractSnapshot(pool, editorScope, { id: randomUUID(), revision: 3, name: "Branded snapshot" })
  assert(snapshot)
  const printHref = contract + "/versions/" + snapshot.id + "/print"
  const firstWord = editor.waitForEvent("download")
  await button(editor, "Download DOCX draft").click()
  const draftWord = await (await firstWord).path()
  assert.match(word(draftWord, "document"), /Example Studio &amp; Partners/)
  const draftFooter = word(draftWord, "footer1")
  assert.match(draftFooter, /Fictitious footer &amp; partners/)
  assert.match(draftFooter, /w:val="right"/)
  assert.match(draftFooter, /NUMPAGES/)
  assert.match(word(draftWord, "document"), /w:w="12240" w:h="15840"/)

  const next = { ...details, paper: "a4", typeface: "serif", bodyFontSize: 13.5, heading: "Later Studio Letterhead", footer: "Updated company footer", cover: true }
  assert.equal(await saveLetterhead(pool, scope, { id, base: 1, requestId: randomUUID(), details: next }), "saved")
  assert.deepEqual((await readContract(pool, scope)).letterhead, branded.letterhead)
  const printable = await editor.request.get(printHref + "/content")
  assert.equal(printable.status(), 200)
  const html = await printable.text()
  assert.match(html, /Example Studio &amp; Partners/)
  assert.match(html, /size: 215\.9mm 279\.4mm; margin: 27mm/)
  assert.match(html, /font: 12\.5pt\/1\.55/)
  assert(!html.includes(next.heading))
  assert.match(html, /Fictitious footer &amp; partners/)
  assert(!html.includes(next.footer))
  const finalWord = editor.waitForEvent("download")
  await editor.goto(printHref)
  await editor.getByRole("link", { name: "Download Word draft", exact: true }).click()
  const path = await (await finalWord).path()
  const xml = word(path, "document")
  assert.match(xml, /Example Studio &amp; Partners/)
  assert.match(xml, /w:w="12240" w:h="15840"/)
  assert.match(xml, /w:color w:val="1E4F71"/)
  assert.match(word(path, "styles"), /w:rFonts [^>]*w:ascii="Arial"/)
  assert.match(word(path, "styles"), /<w:rPrDefault>[\s\S]*?<w:sz w:val="25"\/>/)
  assert.match(word(path, "footer1"), /Fictitious footer &amp; partners/)
  assert(!word(path, "footer1").includes(next.footer))

  await editor.goto(contract + "/settings")
  await letterhead.selectOption("plain")
  await button(editor, "Preview layout").click()
  await editor.getByText("Saved revision 3", { exact: true }).waitFor()
  await savedLayout.getByText(details.name + " · Version 1", { exact: true }).waitFor()
  await proposedLayout.getByText("Plain layout", { exact: true }).waitFor()
  await savedFrame.getByText(details.heading, { exact: true }).waitFor()
  await preview.getByText(body, { exact: true }).waitFor()
  assert.equal(await savedFrame.getByText(next.heading, { exact: true }).count(), 0)
  assert.equal(await preview.getByText(details.heading, { exact: true }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 3)
  await button(editor, "Apply layout").click()
  await editor.waitForURL(contract)
  assert.equal((await readContract(pool, scope)).letterhead, null)
  await editor.goto(contract + "/versions?compare=3&against=4")
  await editor.getByRole("heading", { name: "Client layout changed", exact: true }).waitFor()
  await editor.getByText("The saved text matches.", { exact: true }).waitFor()
  assert.equal((await changeContractLetterhead(pool, editorScope, {
    base: 3, requestId: randomUUID(), selection: { id, version: 2 },
  })).status, "conflict")
  assert.equal((await restoreContractSnapshot(pool, editorScope, snapshot.id, { base: 4, requestId: randomUUID() })).status, "saved")
  assert.deepEqual((await readContract(pool, scope)).letterhead, branded.letterhead)
  const copyId = randomUUID()
  assert(await duplicateContractSnapshot(pool, editorScope, { snapshotId: snapshot.id, copyId, title: "Independent branded copy" }))
  assert.deepEqual((await readContract(pool, { ...scope, contractId: copyId })).letterhead, branded.letterhead)
  const pageCount = pdf => [...pdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length
  await editor.goto(printHref + "/content")
  const beforeCover = pageCount(await editor.pdf({ preferCSSPageSize: true }))
  assert.equal(await editor.locator(".client-cover").count(), 0)
  await editor.goto(contract)
  await button(editor, "Preview saved contract").click()
  const clientPreview = editor.getByRole("dialog", { name: "Client preview", exact: true })
  const priorLayout = clientPreview.getByText(details.name + ", version 1 · US Letter", { exact: true })
  await priorLayout.waitFor()
  assert.equal((await changeContractLetterhead(pool, editorScope, {
    base: 5, requestId: randomUUID(), selection: { id, version: 2 },
  })).status, "saved")
  await clientPreview.getByText("A newer saved revision is available.", { exact: true }).waitFor()
  await priorLayout.waitFor()
  await clientPreview.getByText(/^Word uses Arial\./).waitFor()
  await button(clientPreview, "Refresh preview").click()
  await clientPreview.getByText(details.name + ", version 2 · A4", { exact: true }).waitFor()
  await clientPreview.getByText(/^Word uses Georgia\./).waitFor()
  await clientPreview.frameLocator('iframe[title="Saved client document"]').getByText(next.heading, { exact: true }).waitFor()
  await button(clientPreview, "Close client preview").click()
  const newLayout = await nameContractSnapshot(pool, editorScope, { id: randomUUID(), revision: 6, name: "With a cover" })
  const withCover = contract + "/versions/" + newLayout.id + "/print"
  await editor.goto(withCover + "/content")
  await editor.locator(".client-cover").getByRole("heading", { name: "Synthetic branded agreement" }).waitFor()
  await editor.locator(".client-cover").getByText("Draft", { exact: true }).waitFor()
  await editor.emulateMedia({ media: "print" })
  assert.equal(await editor.getByText(body, { exact: true }).evaluate(element => getComputedStyle(element).fontSize), "18px")
  assert.equal(pageCount(await editor.pdf({ preferCSSPageSize: true })), beforeCover + 1)

  const coverDownload = editor.waitForEvent("download")
  await editor.goto(withCover)
  await editor.getByRole("link", { name: "Download Word draft", exact: true }).click()
  const coverFile = await (await coverDownload).path()
  const coverXml = word(coverFile, "document")
  assert(word(coverFile, "footer1").includes(next.footer))
  assert.match(word(coverFile, "styles"), /<w:rPrDefault>[\s\S]*?<w:sz w:val="27"\/>/)
  const breakAt = coverXml.indexOf('<w:br w:type="page"/>')
  assert(breakAt > 0)
  assert(coverXml.slice(0, breakAt).includes("Synthetic branded agreement"))
  assert(coverXml.slice(0, breakAt).includes("Later Studio Letterhead"))
  assert(coverXml.slice(breakAt).includes(body))
  assert(!xml.includes('<w:br w:type="page"/>'))

  const brief = { ourParty: "Synthetic supplier", otherParty: "Synthetic customer" }
  assert.equal((await changeContractDraftingBrief(pool, editorScope, { base: 6, requestId: randomUUID(), brief })).status, "saved")
  await editor.goto(contract + "/settings")
  await letterhead.selectOption(alternativeId + ":1")
  await button(editor, "Preview layout").click()
  await editor.getByText("Saved revision 7", { exact: true }).waitFor()
  await savedLayout.getByText(details.name + " · Version 2", { exact: true }).waitFor()
  await proposedLayout.getByText(alternative.name + " · Version 1", { exact: true }).waitFor()
  await savedFrame.getByText(next.heading, { exact: true }).waitFor()
  await preview.getByText(alternative.heading, { exact: true }).waitFor()
  assert.equal(await preview.getByText(next.heading, { exact: true }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 7)

  const replacement = { base: 7, requestId: randomUUID(), selection: { id: alternativeId, version: 1 } }
  const replaced = await changeContractLetterhead(pool, editorScope, replacement)
  assert.equal(replaced.status, "saved")
  assert.equal(replaced.revision, 8)
  const repeated = await changeContractLetterhead(pool, editorScope, replacement)
  assert.equal(repeated.status, "saved")
  assert.equal(repeated.revision, replaced.revision)
  const current = await readContract(pool, scope)
  assert.deepEqual(current.letterhead, { ...alternative, id: alternativeId, version: 1 })
  assert.deepEqual(current.draftingBrief, brief)
  assert.deepEqual(current.draft, branded.draft)
  assert.deepEqual(current.governingLaw, branded.governingLaw)
  assert.deepEqual((await readContract(pool, scope, 3)).letterhead, branded.letterhead)

  assert(await revokeProjectAccess(pool, scope, access.id, access.grantVersion))
  assert.equal((await editor.request.get(savedSource.href)).status(), 404)
  assert.equal((await editor.request.get(proposedSource.href)).status(), 404)
  assert.equal((await editor.request.get(printHref + "/word")).status(), 404)
  assert.equal((await owner.request.get(printHref + "/word")).status(), 200)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
