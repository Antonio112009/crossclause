// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { Pool } from "pg"
import { setContractFavourite } from "../../../src/server/contract-favourites.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { changeContractDraftingBrief, createContract, createContractFromProjectTemplate, listProjectContractEntries, readContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { createProject, readProjectSettings, renameProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const documentList = page => page.locator(".project-contract-entry")
const typeFilter = page => page.getByLabel("Contract type", { exact: true })
const partyFilter = page => page.getByLabel("Recorded party", { exact: true })
const apply = page => page.getByRole("button", { name: "Apply filters", exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const project = { organisationId, actorId, projectId: randomUUID() }
  const projectName = "Synthetic party filter project"
  const created = await createProject(pool, project, project.projectId, projectName)
  assert(created)
  assert.deepEqual(await createProject(pool, project, project.projectId, projectName), created)
  assert.equal(await createProject(pool, project, project.projectId, "A different name for the same request"), null)
  const projectUrl = organisation + "/projects/" + project.projectId
  assert(await createContract(pool, { ...project, contractId: randomUUID() }, "Synthetic NDA", { id: "nda", version: 1 }))
  const blank = { ...project, contractId: randomUUID() }
  assert(await createContract(pool, blank, "Synthetic unclassified draft"))
  const template = await createProjectTemplate(pool, project, randomUUID(), {
    name: "Synthetic internal outline", purpose: "", headings: ["Services"],
  })
  assert(template)
  assert(await createContractFromProjectTemplate(pool, { ...project, contractId: randomUUID() }, "Synthetic template draft", template, null))

  const transactionType = "Synthetic managed service"
  const first = { ...project, contractId: randomUUID() }
  const second = { ...project, contractId: randomUUID() }
  for (const [scope, title, otherParty] of [[first, "Synthetic service one", "Juniper Client"], [second, "Synthetic service two", "juniper client"]]) {
    assert(await createContract(pool, scope, title))
    assert.equal((await changeContractDraftingBrief(pool, scope, {
      requestId: randomUUID(), base: 1, brief: { ourParty: "Riverbank Studio", otherParty, transactionType },
    })).revision, 2)
  }
  assert.equal(await setContractTag(pool, first, "Pilot batch", true), true)
  assert.equal(await setContractFavourite(pool, first, true), "saved")

  await owner.goto(projectUrl)
  await typeFilter(owner).locator("option", { hasText: transactionType }).waitFor({ state: "attached" })
  const partyOptions = partyFilter(owner).locator("option")
  assert.equal(await partyOptions.count(), 3)
  assert.deepEqual((await partyOptions.allTextContents()).slice(1).map(text => text.toLowerCase()), ["juniper client", "riverbank studio"])
  await typeFilter(owner).selectOption({ label: transactionType })
  const type = await typeFilter(owner).inputValue()
  await partyFilter(owner).selectOption({ label: "Riverbank Studio" })
  const party = await partyFilter(owner).inputValue()
  await apply(owner).click()
  await owner.waitForURL(url => url.searchParams.get("type") === type && url.searchParams.get("party") === party)
  await documentList(owner).last().waitFor()
  assert.equal(await documentList(owner).count(), 2)
  assert.doesNotMatch(decodeURIComponent(owner.url()), /Synthetic managed service|Riverbank Studio/i)
  assert.equal(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)

  await owner.getByRole("link", { name: "Favourites", exact: true }).click()
  await owner.waitForURL(url => url.searchParams.get("view") === "favourites")
  assert.equal(await typeFilter(owner).inputValue(), type)
  assert.equal(await partyFilter(owner).inputValue(), party)
  await owner.getByLabel("Tag", { exact: true }).selectOption({ label: "Pilot batch" })
  await owner.getByLabel("Review status", { exact: true }).selectOption("draft")
  await apply(owner).click()
  await owner.waitForURL(url => url.searchParams.get("review") === "draft" && url.searchParams.get("tag") === "pilot batch")
  await documentList(owner).getByRole("link", { name: "Synthetic service one", exact: true }).waitFor()
  assert.equal(await documentList(owner).count(), 1)

  const juniper = await partyFilter(owner).getByRole("option", { name: /Juniper Client/i }).getAttribute("value")
  assert(juniper)
  assert.equal((await changeContractDraftingBrief(pool, second, {
    requestId: randomUUID(), base: 2, brief: { otherParty: "New counterparty", transactionType },
  })).revision, 3)
  await owner.goto(projectUrl + "?party=" + juniper)
  await documentList(owner).getByRole("link", { name: "Synthetic service one", exact: true }).waitFor()
  assert.equal(await documentList(owner).count(), 1)
  assert.equal((await readContract(pool, second, 2)).draftingBrief.otherParty, "juniper client")
  await owner.goto(projectUrl + "?type=project-template")
  await documentList(owner).getByRole("link", { name: "Synthetic template draft", exact: true }).waitFor()
  assert.equal(await documentList(owner).count(), 1)

  await owner.goto(projectUrl + "/people")
  const invite = { email: "party-reader@example.test", name: "Synthetic party reader", role: "reader", password }
  await registerColleague(owner, reader, invite)
  await enrolFirstSession(reader, { origin, ...invite })
  const privateFilter = projectUrl + "?type=" + type + "&party=" + juniper
  const response = await reader.goto(privateFilter)
  assert.equal(response.status(), 200)
  assert.doesNotMatch(await response.text(), /Juniper Client|Riverbank Studio|Synthetic managed service/i)
  assert.equal(await partyFilter(reader).count(), 0)
  assert.equal(await documentList(reader).count(), 5)
  const readerId = (await listProjectAccess(pool, project)).find(person => person.email === invite.email)?.id
  assert(readerId)
  assert((await listProjectContractEntries(pool, { ...project, actorId: readerId })).every(row =>
    row.transactionType === null && row.partyNames.length === 0))

  await reader.goto(projectUrl + "?type=nda")
  await documentList(reader).getByRole("link", { name: "Synthetic NDA", exact: true }).waitFor()
  assert.equal(await documentList(reader).count(), 1)
  const readerScope = { ...project, actorId: readerId }
  assert.equal(await createProject(pool, readerScope, randomUUID(), "Reader project"), null)
  assert.equal(await renameProject(pool, readerScope, 1, "Reader rename"), "unavailable")
  const settings = projectUrl + "/settings"
  const newName = "Renamed filter project"
  await owner.goto(settings)
  await owner.getByLabel("Project name", { exact: true }).fill("Stale settings name")
  assert.equal(await renameProject(pool, project, 1, "Concurrent project name"), "saved")
  await owner.getByRole("button", { name: "Save name", exact: true }).click()
  await owner.getByRole("alert").getByText("The project changed. Reload the page before renaming it.", { exact: true }).waitFor()
  assert.equal((await readProjectSettings(pool, project)).name, "Concurrent project name")
  await owner.reload()
  await owner.getByLabel("Project name", { exact: true }).fill(newName)
  await owner.getByRole("button", { name: "Save name", exact: true }).click()
  await owner.waitForURL(projectUrl)
  await owner.getByRole("heading", { name: newName, exact: true }).waitFor()
  await reader.reload()
  await reader.getByRole("heading", { name: newName, exact: true }).waitFor()
  await documentList(reader).getByRole("link", { name: "Synthetic NDA", exact: true }).waitFor()
  assert.equal(await setProjectArchived(pool, project, 3, true), "saved")
  await owner.goto(privateFilter)
  assert.equal(await partyFilter(owner).count(), 0)
  assert.equal(await documentList(owner).count(), 5)
  await owner.goto(projectUrl + "?type=nda")
  await documentList(owner).getByRole("link", { name: "Synthetic NDA", exact: true }).waitFor()
  assert.equal(await documentList(owner).count(), 1)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
