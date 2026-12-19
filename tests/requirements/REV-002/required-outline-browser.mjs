// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { addClause, moveClause, removeClause } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContractFromProjectTemplate, readContract, saveContract } from "../../../src/server/contracts.ts"
import { publishProjectTemplateVersion, readRequiredOutlineForContract, setProjectTemplateAvailability } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reviewer, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)

  const projectScope = { organisationId: new URL(owner.url()).pathname.split("/")[2],
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, projectId: randomUUID() }
  assert(await createProject(pool, projectScope, projectScope.projectId, "Required outline project"))
  const project = owner.url() + "/projects/" + projectScope.projectId
  await owner.goto(project + "/templates/project")
  await owner.getByText("Create a template outline", { exact: true }).click()
  const name = "Synthetic supply outline"
  await owner.getByLabel("Template name", { exact: true }).fill(name)
  const headings = owner.getByLabel("Clause headings, one per line", { exact: true })
  await headings.fill("Definitions\n  Term\n  Term\nPayment")
  await owner.getByText("Required sections", { exact: true }).click()
  const selection = owner.getByRole("group", { name: "Required sections" })
  const selected = selection.getByRole("checkbox", { name: "1.2. Term", exact: true })
  await selected.check()
  await selection.getByRole("checkbox", { name: "2. Payment", exact: true }).check()
  await headings.fill("Definitions\n  Term\n  Term\nPrice")
  assert.equal(await selected.isChecked(), true)
  assert.equal(await selection.getByRole("checkbox", { name: "2. Price", exact: true }).isChecked(), false)
  await owner.getByRole("button", { name: "Save template outline", exact: true }).click()
  await owner.waitForURL(/\/templates\/project\?template=[a-f0-9-]+$/)
  const source = { id: new URL(owner.url()).searchParams.get("template"), version: 1 }
  assert.deepEqual(await owner.locator(".template-preview ol > li").allTextContents(),
    ["1. Definitions", "1.1. Term", "1.2. Term · Required", "2. Price"])

  const title = "Synthetic supply agreement"
  await owner.getByLabel("Contract title", { exact: true }).fill(title)
  await owner.getByRole("button", { name: "Create from this outline", exact: true }).click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const scope = { ...projectScope, contractId: new URL(contract).pathname.split("/").at(-1) }
  const created = await readContract(pool, scope)
  const [definitions, otherTerm, requiredTerm] = created.draft.order
  const pinned = { name, version: 1, sections: [{ clause: requiredTerm, heading: "Term", number: "1.2" }] }
  assert.deepEqual(await readRequiredOutlineForContract(pool, scope), pinned)
  assert.equal((await createContractFromProjectTemplate(pool, scope, title, source, null))?.id, scope.contractId)
  assert.deepEqual(await readRequiredOutlineForContract(pool, scope), pinned)
  assert.equal((await readContract(pool, scope)).revision, 1)

  const original = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Original terms" })
  assert(original)
  const moved = moveClause(created.draft, definitions, 1)
  assert(moved)
  moved.clauses[requiredTerm] = { ...moved.clauses[requiredTerm], attrs: { ...moved.clauses[requiredTerm].attrs, title: "Renamed selected term" } }
  const next = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: moved })
  assert.equal(next.status, "saved")
  const renamed = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: next.revision, name: "Renamed terms" })
  assert(renamed)

  const removed = removeClause(moved, requiredTerm)
  assert(removed)
  const replacement = addClause(removed, otherTerm, "clause-" + randomUUID(), "Term")
  assert(replacement)
  const last = await saveContract(pool, scope, { requestId: randomUUID(), base: next.revision, draft: replacement })
  assert.equal(last.status, "saved")
  const missing = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: last.revision, name: "Replaced terms" })
  assert(missing)

  assert.equal(await publishProjectTemplateVersion(pool, scope, source, { requestId: randomUUID(), availabilityVersion: 0,
    outline: { name, purpose: "", headings: ["Definitions", "Term", "Term", "Price"], headingDepths: [0, 1, 1, 0],
      requiredFields: [], requiredSections: [2] } }), 2)
  assert.equal(await setProjectTemplateAvailability(pool, scope, source, { base: 0, requestId: randomUUID(), withdrawn: true }), "saved")
  assert.deepEqual(await readRequiredOutlineForContract(pool, scope), pinned)

  const report = (snapshot, download = "") => contract + "/checks" + download + "?snapshot=" + snapshot.id
  const coverage = page => page.getByRole("region", { name: "Required outline sections", exact: true })
  const present = async (page, snapshot, currentHeading) => {
    await page.goto(report(snapshot))
    const row = coverage(page).getByRole("listitem")
    await coverage(page).getByText(name + " · Version 1", { exact: true }).waitFor()
    await row.getByText("1.2. Term · Present" + (currentHeading ? " · Now " + currentHeading : ""), { exact: true }).waitFor()
    const href = await row.getByRole("link", { name: "1.2. Term", exact: true }).getAttribute("href")
    const destination = new URL(href, origin)
    assert.equal(destination.searchParams.get("revision"), String(snapshot.revision))
    assert.equal(destination.searchParams.get("clause"), requiredTerm)
    return destination.href
  }
  await present(owner, original)
  const href = await present(owner, renamed, "Renamed selected term")
  const reportDownload = await owner.request.get(report(renamed, "/report"))
  assert.equal(reportDownload.status(), 200)
  assert((await reportDownload.text()).includes("- [1.2. Term](" + href + ") · Present · Now Renamed selected term"))

  await owner.goto(report(missing))
  await coverage(owner).getByText("1.2. Term · Missing", { exact: true }).waitFor()
  assert.equal(await coverage(owner).getByRole("link").count(), 0)
  const missingReport = await owner.request.get(report(missing, "/report"))
  assert.equal(missingReport.status(), 200)
  assert((await missingReport.text()).includes("- 1.2. Term · Missing"))

  for (const [page, role] of [[reviewer, "reviewer"], [reader, "reader"]]) {
    const colleague = { email: role + "@example.test", name: "Outline " + role, role, password }
    await owner.goto(project + "/people")
    await registerColleague(owner, page, colleague)
    await enrolFirstSession(page, { origin, ...colleague })
  }
  await present(reviewer, original)
  assert.equal((await reader.request.get(report(original))).status(), 404)
  assert.equal((await reader.request.get(report(original, "/report"))).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
