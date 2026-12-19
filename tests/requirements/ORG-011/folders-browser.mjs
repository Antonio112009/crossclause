// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listContractSnapshots, nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { listContractTags, setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProjectFolder, listFolderContracts, moveContractToFolder, renameProjectFolder } from "../../../src/server/project-folders.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

async function createFolder(page, name) {
  await page.getByLabel("New folder name", { exact: true }).fill(name)
  await button(page, "Create folder").click()
  await page.getByRole("heading", { name, level: 1, exact: true }).waitFor()
  return page.url()
}

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const [, , organisationId] = new URL(organisation).pathname.split("/")
  const scope = { organisationId, actorId, projectId: randomUUID() }
  const other = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Folder fixture project"))
  assert(await createProject(pool, other, other.projectId, "Inaccessible folder project"))
  const project = organisation + "/projects/" + scope.projectId
  await owner.goto(project)
  await owner.getByRole("link", { name: "Folders", exact: true }).click()
  await owner.getByRole("heading", { name: "Project folders", exact: true }).waitFor()
  const root = owner.url()
  const parent = await createFolder(owner, "Agreement material")
  const parentId = new URL(parent).searchParams.get("folder")
  assert.equal((await createProjectFolder(pool, scope, parentId, null, "Agreement material")).id, parentId)
  assert.equal(await createProjectFolder(pool, scope, parentId, null, "Changed retry"), null)

  await owner.getByRole("link", { name: "Create subfolder", exact: true }).click()
  const child = await createFolder(owner, "Receipts")
  const childId = new URL(child).searchParams.get("folder")
  const crumb = owner.getByRole("navigation", { name: "Folder path", exact: true })
  assert.equal(await crumb.getByRole("link", { name: "Folders" }).getAttribute("href"), new URL(root).pathname)
  assert.equal(new URL(await crumb.getByRole("link", { name: "Agreement material" }).getAttribute("href"), origin).href, parent)
  await owner.getByLabel("Folder name", { exact: true }).fill("Invoice records")
  await button(owner, "Save name").click()
  await owner.getByRole("heading", { name: "Invoice records", level: 1, exact: true }).waitFor()
  assert.equal(owner.url(), child)
  assert.equal(await renameProjectFolder(pool, scope, childId, 1, "Stale override"), "conflict")
  assert.equal(await renameProjectFolder(pool, scope, childId, 1, "Invoice records"), "saved")
  assert.equal(await createProjectFolder(pool, other, randomUUID(), parentId, "Foreign folder"), null)
  assert.equal((await owner.request.get(organisation + "/projects/" + other.projectId + "/folders?folder=" + childId)).status(), 404)

  const contractId = randomUUID()
  const contractScope = { ...scope, contractId }
  const title = "Synthetic equipment agreement"
  const contract = project + "/contracts/" + contractId
  assert(await createContract(pool, contractScope, title))
  const original = await readContract(pool, contractScope)
  const snapshot = await nameContractSnapshot(pool, contractScope, { id: randomUUID(), revision: 1, name: "Initial terms" })
  const foreignTarget = await createProjectFolder(pool, other, randomUUID(), null, "Another project folder")
  assert(snapshot && foreignTarget)
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: foreignTarget.id, version: 1 }), "unavailable")
  const contractRow = page => page.getByRole("region", { name: "Contracts", exact: true })
    .getByRole("row").filter({ hasText: title })
  const label = "Procurement review"

  await owner.goto(contract)
  await owner.getByRole("link", { name: "Tags", exact: true }).click()
  await owner.getByRole("heading", { name: "Contract tags", exact: true }).waitFor()
  await owner.getByLabel("Tag label", { exact: true }).fill(label)
  await button(owner, "Add tag").click()
  await owner.getByText(label, { exact: true }).waitFor()
  assert.equal(await setContractTag(pool, contractScope, label.toLowerCase(), true), true)
  assert.deepEqual((await listContractTags(pool, contractScope)).get(contractId), [label])
  assert.equal(await setContractTag(pool, { ...other, contractId }, label, true), false)
  const secondId = randomUUID()
  const secondTitle = "Synthetic renewal agreement"
  assert(await createContract(pool, { ...scope, contractId: secondId }, secondTitle))
  assert.equal(await setContractTag(pool, { ...scope, contractId: secondId }, "Renewal", true), true)
  assert.equal(await moveContractToFolder(pool, scope, { contractId: secondId, folderId: parentId, version: 1 }), "saved")
  await owner.goto(project)
  await contractRow(owner).getByText(label, { exact: true }).waitFor()
  await owner.getByLabel("Tag", { exact: true }).selectOption({ label })
  await button(owner, "Apply filters").click()
  await owner.waitForURL(url => url.pathname === new URL(project).pathname && url.searchParams.get("tag") === "procurement review")
  await owner.getByRole("link", { name: title, exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: secondTitle, exact: true }).count(), 0)
  await button(owner, "Cards").click()
  assert.equal(await owner.getByRole("link", { name: secondTitle, exact: true }).count(), 0)
  assert.equal(await owner.getByLabel("Tag", { exact: true }).inputValue(), "procurement review")
  await button(owner, "Favourite " + title).click()
  await owner.getByRole("button", { name: "Favourite " + title, exact: true, pressed: true }).waitFor()
  await owner.getByRole("link", { name: "Favourites", exact: true }).click()
  await owner.waitForURL(project + "?view=favourites&tag=procurement+review")
  await owner.getByRole("link", { name: title, exact: true }).waitFor()
  await button(owner, "List").click()

  await owner.goto(root)
  await owner.getByLabel("Tag", { exact: true }).selectOption({ label: "Renewal" })
  await button(owner, "Apply tag filter").click()
  await owner.waitForURL(root + "?tag=renewal")
  await owner.getByText("No contracts match the selected tag in this folder.", { exact: true }).waitFor()
  await owner.goto(root)
  const tree = owner.getByRole("region", { name: "Folders", exact: true })
  const expand = tree.getByRole("button", { name: "Show or hide Agreement material", exact: true })
  const nested = tree.getByRole("link", { name: "Invoice records", exact: true })
  await expand.press("Enter")
  await nested.waitFor()
  assert.equal(new URL(await nested.getAttribute("href"), origin).href, child)
  await expand.press("Enter")
  await nested.waitFor({ state: "hidden" })
  const row = contractRow(owner)
  const drag = row.locator('[draggable="true"]')
  const visibleFolder = owner.getByRole("region", { name: "Folders", exact: true })
    .getByRole("link", { name: "Agreement material", exact: true })
  await drag.dragTo(visibleFolder)
  await row.getByText("Destination · Project root / Agreement material", { exact: true }).waitFor()
  await button(row, "Cancel").click()
  assert.equal(owner.url(), root)
  await row.getByRole("link", { name: title, exact: true }).waitFor()
  await row.getByText("Move", { exact: true }).press("Enter")
  const destination = "Project root / Agreement material / Invoice records"
  await row.getByLabel("Destination folder", { exact: true }).selectOption({ label: destination })
  await row.getByText("Destination · " + destination, { exact: true }).waitFor()
  await button(row, "Move contract").press("Enter")
  await owner.waitForURL(child)
  await row.getByRole("link", { name: title, exact: true }).waitFor()
  await row.getByText(label, { exact: true }).waitFor()
  assert.equal(new URL(await row.getByRole("link", { name: title, exact: true }).getAttribute("href"), origin).href, contract)
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: childId, version: 1 }), "saved")
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: null, version: 1 }), "conflict")
  await owner.goto(root)
  await owner.getByRole("region", { name: "Contracts", exact: true })
    .getByText("No contracts in this folder.", { exact: true }).waitFor()

  await owner.goto(child)
  await drag.dragTo(crumb.getByRole("link", { name: "Folders", exact: true }))
  await row.getByText("Destination · Project root", { exact: true }).waitFor()
  await button(row, "Move contract").click()
  await owner.waitForURL(root)
  await row.getByRole("link", { name: title, exact: true }).waitFor()
  await row.getByText(label, { exact: true }).waitFor()
  assert.deepEqual(await readContract(pool, contractScope), original)
  assert.deepEqual(await listContractSnapshots(pool, contractScope), [snapshot])

  await owner.goto(child)
  await owner.getByRole("link", { name: "New contract", exact: true }).click()
  const draftTitle = "Nested draft"
  await owner.getByLabel("Contract title", { exact: true }).fill(draftTitle)
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(project + "/contracts/*")
  const draftId = new URL(owner.url()).pathname.split("/").at(-1)
  const draftScope = { ...scope, contractId: draftId }
  const createHere = (folderId, target = draftScope) => createContract(pool, target, draftTitle, undefined, null, folderId)
  assert.equal((await createHere(childId)).id, draftId)
  assert.equal(await createHere(parentId), null)
  const denied = { ...scope, contractId: randomUUID() }
  assert.equal(await createHere(foreignTarget.id, denied), null)
  assert.equal(await readContract(pool, denied), null)
  assert.deepEqual(await listFolderContracts(pool, scope, childId), [{ id: draftId, title: draftTitle, folderVersion: 1 }])
  await owner.goto(child)
  await owner.getByRole("link", { name: draftTitle, exact: true }).waitFor()
  await owner.goto(root)
  assert.equal(await owner.getByRole("link", { name: draftTitle, exact: true }).count(), 0)

  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Folder reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const access = await listProjectAccess(pool, scope)
  const readerId = access.find(person => person.email === invitee.email)?.id
  assert(readerId)
  await reader.goto(child)
  await reader.getByRole("heading", { name: "Invoice records", level: 1, exact: true }).waitFor()
  assert.equal(await button(reader, "Create blank draft").count(), 0)
  assert.equal(await createHere(childId, { ...denied, actorId: readerId }), null)
  assert.equal(await button(reader, "Create folder").count(), 0)
  assert.equal(await createProjectFolder(pool, { ...scope, actorId: readerId }, randomUUID(), parentId, "Reader write"), null)
  assert.equal(await renameProjectFolder(pool, { ...scope, actorId: readerId }, childId, 2, "Reader rename"), "unavailable")
  await reader.goto(root)
  await contractRow(reader).getByRole("link", { name: title, exact: true }).waitFor()
  await contractRow(reader).getByText(label, { exact: true }).waitFor()
  assert.equal(await contractRow(reader).getByText("Move", { exact: true }).count(), 0)
  assert.equal(await contractRow(reader).locator("[draggable]").count(), 0)
  assert.equal(await moveContractToFolder(pool, { ...scope, actorId: readerId }, { contractId, folderId: childId, version: 3 }), "unavailable")
  await reader.goto(contract + "/tags")
  await reader.getByText(label, { exact: true }).waitFor()
  assert.equal(await button(reader, "Add tag").count(), 0)
  assert.equal(await button(reader, "Remove tag " + label).count(), 0)
  assert.equal(await setContractTag(pool, { ...contractScope, actorId: readerId }, label, false), false)

  await reader.goto(organisation + "/search")
  await reader.getByLabel("Words or quoted phrase", { exact: true }).fill('"Invoice records"')
  await button(reader, "Search").click()
  const hit = reader.getByRole("region", { name: "Folders", exact: true }).getByRole("link", { name: /Invoice records/ })
  await hit.click()
  await reader.waitForURL(child)
  await owner.goto(project + "/people")
  await button(owner, "Remove access for Folder reader").click()
  await button(owner, "Remove access for Folder reader").waitFor({ state: "hidden" })
  assert.equal((await reader.request.get(child)).status(), 404)
  assert.equal((await reader.request.get(contract + "/tags")).status(), 404)
  assert.deepEqual((await listContractTags(pool, { ...contractScope, actorId: readerId })).get(contractId), undefined)
  await owner.goto(contract + "/tags")
  await button(owner, "Remove tag " + label).click()
  await owner.getByText("No tags on this contract.", { exact: true }).waitFor()
  assert.equal(await setContractTag(pool, contractScope, label, false), true)
  assert.deepEqual(await readContract(pool, contractScope), original)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
