// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listLetterheads, listLetterheadVersions, saveLetterhead } from "../../../src/server/letterheads.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const heading = page => page.getByLabel("First-page heading line", { exact: true })
const footer = page => page.getByLabel("Footer line", { exact: true })
const runningHeader = page => page.getByLabel("Header from page 2", { exact: true })
const runningSample = page => page.locator("[data-running-header-sample]")
const sample = page => page.frameLocator('iframe[title="Sample contract layout"]')
const cover = page => page.getByLabel("Add a title page", { exact: true })

try {
  const workspaceSession = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const owner = await workspaceSession.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  await owner.getByRole("link", { name: "Letterheads", exact: true }).click()
  await sample(owner).getByText("Draft", { exact: true }).waitFor()
  const undo = button(owner, "Undo last change")
  assert(await undo.isDisabled())
  assert.equal(await runningHeader(owner).inputValue(), "")
  const name = "Synthetic client layout"
  await owner.getByLabel("Letterhead name", { exact: true }).fill(name)
  await owner.getByLabel("Paper size", { exact: true }).selectOption("letter")
  await owner.getByLabel("Margins (mm)", { exact: true }).fill("27")
  await owner.getByLabel("Typeface", { exact: true }).selectOption("sans")
  await owner.getByLabel("Heading colour", { exact: true }).fill("#1e4f71")
  const originalHeading = "Example Studio & <Partners>"
  const originalFooter = "Fictitious Studio & Partners"
  await heading(owner).fill(originalHeading)
  await footer(owner).fill(originalFooter)
  await sample(owner).getByText(originalFooter, { exact: true }).waitFor()
  await sample(owner).getByText(originalHeading, { exact: true }).waitFor()
  const margin = owner.getByLabel("Margins (mm)", { exact: true })
  await margin.fill("12")
  await owner.getByRole("status").getByText("Choose margins between 15 and 35 mm, and use a dark heading colour.").waitFor()
  await undo.click()
  assert.equal(await margin.inputValue(), "27")
  const bodySize = owner.getByLabel("Body text size (pt)", { exact: true })
  assert.equal(await bodySize.inputValue(), "11.5")
  await bodySize.fill("9.5")
  await owner.getByRole("status").getByText(/Choose a body text size from 10 to 14 points/).waitFor()
  await undo.click()
  assert.equal(await bodySize.inputValue(), "11.5")
  await bodySize.fill("12.5")
  await owner.waitForFunction(() => document.querySelector('iframe[title="Sample contract layout"]')?.getAttribute("srcdoc")?.includes("font: 12.5pt/1.55"))
  await sample(owner).getByText(originalHeading, { exact: true }).waitFor()
  const sampleTitle = sample(owner).getByRole("heading", { name: "Sample services agreement", exact: true })
  assert.equal(await sampleTitle.evaluate(element => getComputedStyle(element).color), "rgb(30, 79, 113)")
  assert.match(await sampleTitle.evaluate(element => getComputedStyle(element).fontFamily), /Arial/)
  const getSample = page => page.locator('iframe[title="Sample contract layout"]').getAttribute("srcdoc")
  const print = await browser.newPage()
  await print.setContent(await getSample(owner))
  const pdf = await print.pdf({ preferCSSPageSize: true })
  assert.match(pdf.toString("latin1"), /\/MediaBox \[0 0 612 792\]/)
  await print.close()
  await button(owner, "Create letterhead").click()
  await owner.getByText(name + " · Version 1", { exact: true }).waitFor()
  const location = owner.url()
  const id = new URL(location).searchParams.get("letterhead")
  assert.equal((await listLetterheads(pool, scope))[0].id, id)
  assert.equal((await listLetterheadVersions(pool, scope, id))[0].bodyFontSize, 12.5)

  const stale = await workspaceSession.newPage()
  await stale.setViewportSize({ width: 780, height: 900 })
  stale.setDefaultTimeout(7500)
  await stale.goto(location)
  await heading(stale).fill("An unsaved alternative")

  const revised = "Example Studio Ltd"
  const revisedFooter = "Fictitious Studio Ltd"
  const revisedHeader = "Synthetic client working copy"
  assert(await undo.isDisabled())
  await runningHeader(owner).fill(revisedHeader)
  await runningSample(owner).getByText(revisedHeader, { exact: true }).waitFor()
  assert.equal(await runningSample(owner).evaluate(element => getComputedStyle(element).color), "rgb(30, 79, 113)")
  await undo.click()
  assert.equal(await runningHeader(owner).inputValue(), "")
  await runningSample(owner).waitFor({ state: "hidden" })
  await cover(owner).check()
  await heading(owner).fill(revised + " temporary")
  await heading(owner).fill(revised)
  await footer(owner).fill(revisedFooter)
  await sample(owner).getByText(revisedFooter, { exact: true }).waitFor()
  await undo.click()
  assert.equal(await footer(owner).inputValue(), originalFooter)
  assert.equal(await heading(owner).inputValue(), revised)
  await sample(owner).getByText(originalFooter, { exact: true }).waitFor()
  await undo.click()
  assert.equal(await heading(owner).inputValue(), originalHeading)
  assert(await cover(owner).isChecked())
  await undo.click()
  assert.equal(await cover(owner).isChecked(), false)
  assert(await undo.isDisabled())
  assert(await button(owner, "Save new version").isDisabled())
  assert.deepEqual((await listLetterheadVersions(pool, scope, id)).map(entry => entry.version), [1])

  await cover(owner).check()
  await sample(owner).locator(".client-cover").getByRole("heading", { name: "Sample services agreement" }).waitFor()
  await heading(owner).fill(revised)
  await footer(owner).fill(revisedFooter)
  await runningHeader(owner).fill(revisedHeader)
  await button(owner, "Reset").click()
  assert(await undo.isDisabled())
  assert.equal(await runningHeader(owner).inputValue(), "")
  assert.equal(await heading(owner).inputValue(), originalHeading)
  assert.equal(await footer(owner).inputValue(), originalFooter)
  assert.equal(await cover(owner).isChecked(), false)
  assert(await button(owner, "Save new version").isDisabled())
  await heading(owner).fill(revised)
  await footer(owner).fill(revisedFooter)
  await cover(owner).check()
  await runningHeader(owner).fill(revisedHeader)
  await button(owner, "Save new version").click()
  await owner.getByText(name + " · Version 2", { exact: true }).waitFor()
  assert.equal(await runningHeader(owner).inputValue(), revisedHeader)
  assert.equal(await cover(owner).isChecked(), true)
  await sample(owner).getByText(revised, { exact: true }).waitFor()

  await button(stale, "Save new version").click()
  await stale.getByRole("alert").filter({ hasText: /A newer version may exist/ }).waitFor()
  assert.equal(await heading(stale).inputValue(), "An unsaved alternative")
  const stored = await listLetterheadVersions(pool, scope, id)
  assert.deepEqual(stored.map(entry => [entry.version, entry.heading, entry.footer, entry.runningHeader, entry.createdBy]), [
    [2, revised, revisedFooter, revisedHeader, scope.actorId], [1, originalHeading, originalFooter, "", scope.actorId],
  ])
  await owner.getByRole("link", { name: "Version 1", exact: true }).click()
  await sample(owner).getByText(originalHeading, { exact: true }).waitFor()
  assert(await heading(owner).isDisabled())
  assert.equal(await footer(owner).inputValue(), originalFooter)
  assert.equal(await runningHeader(owner).inputValue(), "")
  assert(await runningHeader(owner).isDisabled())
  assert.equal(await cover(owner).isChecked(), false)
  assert.equal(await button(owner, "Save new version").count(), 0)
  await owner.getByRole("link", { name: "Current version", exact: true }).click()
  await sample(owner).getByText(revised, { exact: true }).waitFor()

  const cleared = { ...stored[0], footer: "", runningHeader: "" }
  const requestId = randomUUID()
  assert.equal(await saveLetterhead(pool, scope, { id, base: 2, requestId, details: cleared }), "saved")
  assert.equal(await saveLetterhead(pool, scope, { id, base: 2, requestId, details: cleared }), "saved")
  assert.equal(await saveLetterhead(pool, scope, { id, base: 3, requestId: randomUUID(), details: cleared }), "unchanged")
  assert.deepEqual((await listLetterheadVersions(pool, scope, id)).map(entry => [entry.version, entry.footer, entry.runningHeader]), [
    [3, "", ""], [2, revisedFooter, revisedHeader], [1, originalFooter, ""],
  ])

  const other = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Other letterhead organisation"))
  assert.deepEqual(await listLetterheads(pool, other), [])
  assert.equal((await owner.request.get(location.replace(scope.organisationId, other.organisationId))).status(), 404)

  const editor = await browser.newPage()
  editor.setDefaultTimeout(7500)
  const projectId = randomUUID()
  assert(await createProject(pool, { ...scope, projectId }, projectId, "Shared project"))
  await owner.goto(workspace + "/projects/" + projectId + "/people")
  const invitee = { email: "editor@example.test", name: "Synthetic Editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const access = (await listProjectAccess(pool, { ...scope, projectId })).find(item => item.email === invitee.email)
  assert(access)
  assert.equal((await editor.request.get(location)).status(), 404)
  const editorScope = { ...scope, actorId: access.id }
  assert.deepEqual(await listLetterheadVersions(pool, editorScope, id), [])
  assert.equal(await saveLetterhead(pool, editorScope, {
    id, base: 3, requestId: randomUUID(), details: stored[0],
  }), "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
