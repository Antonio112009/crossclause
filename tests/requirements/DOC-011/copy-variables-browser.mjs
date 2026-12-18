// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, duplicateContractSnapshot, readContract, saveContract } from "../../../src/server/contracts.ts"
import { linkSnapshotSchedule, listSchedulesOmittedFromCopy, readSnapshotScheduleRegister } from "../../../src/server/snapshot-schedules.ts"
import { createProject } from "../../../src/server/projects.ts"
import { draftTextVariables } from "../../../src/lib/text-variables.ts"
import { references } from "../../../src/lib/contract.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Copy fixture project"))
  assert(await createContract(pool, scope, "Synthetic copy agreement", { id: "sow", version: 1 }, { code: "EW", customName: null }))
  const initial = await readContract(pool, scope)
  const draft = structuredClone(initial.draft)
  const [first, second] = draft.order
  const field = { id: randomUUID(), name: "Delivery contact", value: "Sample Duty Officer" }
  const literal = "Literal Sample Duty Officer still applies."
  draft.clauses[first].content[0].content = [
    { type: "textVariable", attrs: { ...field } }, { type: "text", text: " " + literal + " " },
    { type: "reference", attrs: { target: second } },
  ]
  draft.clauses[second].content[0].content = [{ type: "textVariable", attrs: { ...field } }]
  const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
  assert.equal(saved.status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Reusable version" })
  assert(snapshot)

  const schedule = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, schedule, "Synthetic delivery schedule"))
  const pinnedSchedule = await nameContractSnapshot(pool, schedule, { id: randomUUID(), revision: 1, name: "Delivery dates" })
  assert(pinnedSchedule)
  const unlinked = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Unlinked snapshot" })
  assert(unlinked)
  assert(await linkSnapshotSchedule(pool, { ...scope, snapshotId: snapshot.id }, randomUUID(), `${schedule.contractId}:${pinnedSchedule.id}`))

  const current = structuredClone(draft)
  for (const id of [first, second]) current.clauses[id].content[0].content[0].attrs.value = "Later Contact"
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: current })).status, "saved")
  const invalid = randomUUID()
  assert.equal(await duplicateContractSnapshot(pool, scope, {
    snapshotId: snapshot.id, copyId: invalid, title: "Unknown field copy", variables: new Map([[randomUUID(), "No field"]]),
  }), null)
  assert.equal(await readContract(pool, { ...scope, contractId: invalid }), null)

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(contract + "/versions")
  const quickCopy = page.locator("#snapshot-" + snapshot.id)
  const omittedLabel = "Schedules left out of the copy"
  const omittedLine = "Synthetic delivery schedule · Delivery dates · Revision 1"
  await quickCopy.getByText("Create a draft from this snapshot", { exact: true }).click()
  await quickCopy.getByRole("region", { name: omittedLabel }).getByText(omittedLine, { exact: true }).waitFor()
  const otherSnapshot = page.locator("#snapshot-" + unlinked.id)
  await otherSnapshot.getByText("Create a draft from this snapshot", { exact: true }).click()
  assert.equal(await otherSnapshot.getByRole("region", { name: omittedLabel }).count(), 0)
  await quickCopy.getByRole("link", { name: "Review text variables before copying", exact: true }).click()
  await page.getByRole("heading", { name: "Create a copy", exact: true }).waitFor()
  await page.getByRole("region", { name: omittedLabel }).getByText(omittedLine, { exact: true }).waitFor()
  const input = page.getByLabel(field.name, { exact: true })
  assert.equal(await input.inputValue(), field.value)
  await page.getByLabel("New draft title", { exact: true }).fill("Independent field copy")
  const replacement = "Synthetic Replacement Contact"
  await input.fill(replacement)
  await button(page, "Create copy").click()
  await page.waitForURL(url => url.pathname.endsWith("/contracts/" + url.pathname.split("/").at(-1)) && url.href !== contract)
  const copyId = new URL(page.url()).pathname.split("/").at(-1)
  assert.notEqual(copyId, scope.contractId)
  const copy = await readContract(pool, { ...scope, contractId: copyId })
  assert.equal(copy.title, "Independent field copy")
  assert.equal(copy.revision, 1)
  const copyScope = { ...scope, contractId: copyId }
  const copiedSnapshot = await nameContractSnapshot(pool, copyScope, { id: randomUUID(), revision: 1, name: "Copy baseline" })
  assert(copiedSnapshot)
  assert.equal((await readSnapshotScheduleRegister(pool, { ...copyScope, snapshotId: copiedSnapshot.id })).links.length, 0)
  const originalSchedules = await listSchedulesOmittedFromCopy(pool, scope, [snapshot.id, unlinked.id])
  assert.deepEqual(originalSchedules.get(snapshot.id).map(item => item.snapshotId), [pinnedSchedule.id])
  assert.equal(originalSchedules.has(unlinked.id), false)
  assert.deepEqual(copy.governingLaw, initial.governingLaw)
  assert(copy.draft.order.every(id => !draft.order.includes(id)))
  assert.deepEqual(draftTextVariables(copy.draft).get(field.id), { ...field, value: replacement })
  const [newFirst, newSecond] = copy.draft.order
  assert.deepEqual(references(copy.draft.clauses[newFirst]), [newSecond])
  assert.equal(copy.draft.clauses[newFirst].content[0].content[1].text.trim(), literal)
  assert.deepEqual(draftTextVariables((await readContract(pool, scope, 2)).draft).get(field.id), field)
  assert.equal(draftTextVariables((await readContract(pool, scope)).draft).get(field.id).value, "Later Contact")
  await page.getByTestId("canvas").getByText(replacement, { exact: true }).first().waitFor()
  assert.equal(await page.getByTestId("canvas").getByText(replacement, { exact: true }).count(), 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
