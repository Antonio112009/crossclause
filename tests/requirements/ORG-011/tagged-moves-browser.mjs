// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { contractTabStorageKey } from "../../../src/lib/contract-tabs.ts"
import { listContractSnapshots, nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { listContractTags, setContractTag } from "../../../src/server/contract-tags.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProjectFolder, listFolderContracts, moveContractToFolder } from "../../../src/server/project-folders.ts"
import { setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const tabs = page => page.getByRole("navigation", { name: "Open contracts", exact: true })
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Nested move acceptance")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Nested move acceptance", exact: true }).waitFor()
  const project = page.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, actorId }
  const contractId = randomUUID()
  const appendixId = randomUUID()
  const contractScope = { ...scope, contractId }
  const title = "Synthetic tagged agreement"
  const appendixTitle = "Synthetic comparison agreement"
  const tag = "Invoice review"
  assert(await createContract(pool, contractScope, title, { id: "sow", version: 1 }))
  assert(await createContract(pool, { ...scope, contractId: appendixId }, appendixTitle))
  const { draft } = await readContract(pool, contractScope)
  const [first, second] = draft.order
  const referencedText = "This saved passage stays linked after a folder move."
  draft.clauses[first].content = [
    { type: "paragraph", content: [{ type: "text", text: "See " }, { type: "reference", attrs: { target: second } }] },
  ]
  draft.clauses[second].content = [{ type: "paragraph", content: [{ type: "text", text: referencedText }] }]
  assert.equal((await saveContract(pool, contractScope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const original = await readContract(pool, contractScope)
  const snapshot = await nameContractSnapshot(pool, contractScope, { id: randomUUID(), revision: 2, name: "Original terms" })
  assert(snapshot)
  assert.equal(await setContractTag(pool, contractScope, tag, true), true)
  const parent = await createProjectFolder(pool, scope, randomUUID(), null, "Accounts")
  const child = await createProjectFolder(pool, scope, randomUUID(), parent.id, "Nested billing")
  assert(parent && child)
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: parent.id, version: 1 }), "saved")
  assert.equal(await createProjectFolder(pool, scope, child.id, child.id, "Nested billing"), null)
  assert.equal(await createProjectFolder(pool, scope, parent.id, child.id, "Accounts"), null)

  const contract = project + "/contracts/" + contractId
  const fixed = contract + "?revision=2"
  const appendix = project + "/contracts/" + appendixId
  await page.goto(appendix)
  await page.getByRole("navigation", { name: "Open contracts", exact: true }).getByRole("link", { name: appendixTitle, exact: true }).waitFor()
  await page.waitForFunction(({ key, path }) => JSON.parse(localStorage.getItem(key) ?? "[]").includes(path), {
    key: contractTabStorageKey(actorId, organisationId), path: new URL(appendix).pathname,
  })
  await page.goto(fixed)
  await tabs(page).getByRole("link", { name: appendixTitle, exact: true }).waitFor()
  const parentUrl = project + "/folders?folder=" + parent.id
  const childUrl = project + "/folders?folder=" + child.id
  const row = page.getByRole("region", { name: "Contracts", exact: true }).getByRole("listitem").filter({ hasText: title })
  await page.goto(parentUrl)
  const childFolder = page.getByRole("region", { name: "Folders", exact: true }).getByRole("link", { name: child.name, exact: true })
  await row.locator('[draggable="true"]').dragTo(childFolder)
  await row.getByText("Destination · Project root / Accounts / Nested billing", { exact: true }).waitFor()
  await button(row, "Move contract").click()
  await page.waitForURL(childUrl)
  await row.getByText(tag, { exact: true }).waitFor()

  await row.getByRole("link", { name: title, exact: true }).click()
  await page.waitForURL(contract)
  await tabs(page).getByRole("link", { name: appendixTitle, exact: true }).waitFor()
  const versionTab = tabs(page).getByRole("link", { name: title + ", revision 2", exact: true })
  assert.equal(new URL(await versionTab.getAttribute("href"), origin).href, fixed)
  await versionTab.click()
  await page.waitForURL(fixed)
  await page.getByTestId("canvas").locator('[data-reference="' + second + '"]').click()
  await page.getByRole("complementary", { name: "Reference inspector" }).getByText(referencedText, { exact: true }).waitFor()

  await page.goto(childUrl)
  await row.getByText("Move", { exact: true }).press("Enter")
  const destination = row.getByLabel("Destination folder", { exact: true })
  await destination.focus()
  await destination.selectOption(parent.id)
  assert.equal(await destination.inputValue(), parent.id)
  await row.getByText("Destination · Project root / Accounts", { exact: true }).waitFor()
  await page.keyboard.press("Tab")
  assert(await button(row, "Move contract").evaluate(element => document.activeElement === element))
  await page.keyboard.press("Enter")
  await page.waitForURL(parentUrl)
  await row.getByText(tag, { exact: true }).waitFor()
  await row.getByRole("link", { name: title, exact: true }).click()
  await tabs(page).getByRole("link", { name: appendixTitle, exact: true }).waitFor()
  await versionTab.waitFor()
  assert.deepEqual(await readContract(pool, contractScope), original)
  assert.deepEqual(await listContractSnapshots(pool, contractScope), [snapshot])
  assert.deepEqual((await listContractTags(pool, contractScope)).get(contractId), [tag])

  const [placement] = await listFolderContracts(pool, scope, parent.id)
  assert.equal(placement.id, contractId)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal(await moveContractToFolder(pool, scope, { contractId, folderId: child.id, version: placement.folderVersion }), "unavailable")
  await page.goto(parentUrl)
  await row.getByText(tag, { exact: true }).waitFor()
  assert.equal(await row.getByText("Move", { exact: true }).count(), 0)
  const [archivedPlacement] = await listFolderContracts(pool, scope, parent.id)
  assert.deepEqual(archivedPlacement, placement)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
