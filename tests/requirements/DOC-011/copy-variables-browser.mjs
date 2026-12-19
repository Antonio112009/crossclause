// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote, listContractNotes } from "../../../src/server/contract-notes.ts"
import { enqueueIntegrityRun, integrityCheck, listIntegrityRuns, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { listSnapshotReviewRequests, returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, duplicateContractSnapshot, listContracts, readContract, saveContract, snapshotCopyId } from "../../../src/server/contracts.ts"
import { linkSnapshotSchedule, listSchedulesOmittedFromCopy, readSnapshotScheduleRegister } from "../../../src/server/snapshot-schedules.ts"
import { readCopySubstitutions } from "../../../src/server/copy-substitutions.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { draftTextVariables } from "../../../src/lib/text-variables.ts"
import { references } from "../../../src/lib/contract.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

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
  const destination = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, destination, destination.projectId, "Destination project fixture"))
  const archived = { ...scope, projectId: randomUUID() }
  assert(await createProject(pool, archived, archived.projectId, "Archived copy project fixture"))
  const archiveSettings = await readProjectSettings(pool, archived)
  assert.equal(await setProjectArchived(pool, archived, archiveSettings.version, true), "saved")
  const foreign = { ...scope, organisationId: randomUUID(), projectId: randomUUID() }
  assert(await createOrganisation(pool, foreign, "Another synthetic copy organisation"))
  assert(await createProject(pool, foreign, foreign.projectId, "Foreign copy project fixture"))
  assert(await createContract(pool, scope, "Synthetic copy agreement", { id: "sow", version: 1 }, { code: "EW", customName: null }))
  const initial = await readContract(pool, scope)
  const draft = structuredClone(initial.draft)
  const [first, second] = draft.order
  const field = { id: randomUUID(), name: "Customer party", value: "Sample Customer Limited" }
  const price = { id: randomUUID(), name: "Monthly fee", value: "500 GBP" }
  const deliveryDate = { id: randomUUID(), name: "Delivery date", value: "12 March 2027" }
  const literal = "Literal Sample Customer Limited still applies."
  const removedClause = "clause-" + randomUUID()
  draft.clauses[first].content[0].content = [
    { type: "textVariable", attrs: { ...field } },
    { type: "text", text: " " + literal + " ", marks: [{ type: "bold" }] },
    { type: "reference", attrs: { target: second } },
    { type: "text", text: " or " },
    { type: "reference", attrs: { target: removedClause } },
  ]
  draft.clauses[second].content[0].content = [
    { type: "textVariable", attrs: { ...field } },
    { type: "text", text: " costs " },
    { type: "textVariable", attrs: { ...price } },
    { type: "text", text: " due on " },
    { type: "textVariable", attrs: { ...deliveryDate } },
  ]
  const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
  assert.equal(saved.status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Reusable version" })
  assert(snapshot)
  const privateNote = "Internal source discussion about these fictional terms."
  const reviewReason = "Synthetic return reason for the original version."
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: first, reason: "note", body: privateNote }))
  assert(await submitSnapshotForReview(pool, scope, snapshot.id))
  assert.equal(await returnSnapshotForRevision(pool, scope, snapshot.id, reviewReason), "saved")
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, randomUUID(), integrityCheck.clauses))
  assert(await processIntegrityRun(pool))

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

  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const review = contract + "/versions?copy=" + snapshot.id
  const destinationField = browserPage => browserPage.getByLabel("Destination project", { exact: true })
  const colleaguePage = await browser.newPage()
  colleaguePage.setDefaultTimeout(7500)
  await page.goto(project + "/people")
  const invitee = { email: "source-editor@example.test", name: "Synthetic copy editor", role: "editor", password }
  await registerColleague(page, colleaguePage, invitee)
  await enrolFirstSession(colleaguePage, { origin, ...invitee })
  await colleaguePage.goto(review)
  await destinationField(colleaguePage).waitFor()
  assert.deepEqual(await destinationField(colleaguePage).locator("option").allTextContents(), ["Copy fixture project"])
  const colleague = (await listProjectAccess(pool, scope)).find(person => person.email === invitee.email)
  assert(colleague)
  const blockedRequest = { snapshotId: snapshot.id, copyId: randomUUID(), title: "Unavailable destination copy" }
  assert.equal(await duplicateContractSnapshot(pool, { ...scope, actorId: colleague.id }, {
    ...blockedRequest, destinationProjectId: destination.projectId,
  }), null)
  assert.equal(await duplicateContractSnapshot(pool, scope, {
    ...blockedRequest, destinationProjectId: foreign.projectId,
  }), null)

  await page.goto(contract + "/versions")
  const quickCopy = page.locator("#snapshot-" + snapshot.id)
  const omittedLabel = "Schedules left out of the copy"
  const omittedLine = "Synthetic delivery schedule · Delivery dates · Revision 1"
  await quickCopy.getByText("Create a draft from this snapshot", { exact: true }).click()
  await quickCopy.getByRole("region", { name: omittedLabel }).getByText(omittedLine, { exact: true }).waitFor()
  const otherSnapshot = page.locator("#snapshot-" + unlinked.id)
  await otherSnapshot.getByText("Create a draft from this snapshot", { exact: true }).click()
  assert.equal(await otherSnapshot.getByRole("region", { name: omittedLabel }).count(), 0)
  await quickCopy.getByRole("link", { name: "Review copy options", exact: true }).click()
  await page.getByRole("heading", { name: "Create a copy", exact: true }).waitFor()
  await page.getByRole("region", { name: "Source schedules" }).getByText(omittedLine, { exact: true }).waitFor()
  const picker = destinationField(page)
  assert.equal(await picker.inputValue(), scope.projectId)
  assert.deepEqual(await picker.locator("option").allTextContents(), ["Copy fixture project", "Destination project fixture"])
  await picker.selectOption(destination.projectId)
  const input = page.getByLabel(field.name, { exact: true })
  assert.equal(await input.inputValue(), field.value)
  await page.getByLabel("New draft title", { exact: true }).fill("Independent field copy")
  const replacement = "Synthetic Replacement Customer Limited"
  const revisedDate = "23 April 2027"
  const dateInput = page.getByLabel(deliveryDate.name, { exact: true })
  assert.equal(await dateInput.inputValue(), deliveryDate.value)
  await input.fill(replacement)
  await dateInput.fill(revisedDate)
  const request = page.locator('input[name="copyRequestId"]')
  const requestId = await request.inputValue()
  const destinationSettings = await readProjectSettings(pool, destination)
  assert.equal(await setProjectArchived(pool, destination, destinationSettings.version, true), "saved")
  await button(page, "Create copy").click()
  await page.getByRole("alert").getByText("Could not create the copy. Check access to both projects and try again.", { exact: true }).waitFor()
  assert.equal(await input.inputValue(), replacement)
  assert.equal(await dateInput.inputValue(), revisedDate)
  assert.equal(await picker.inputValue(), destination.projectId)
  assert.deepEqual(await listContracts(pool, destination), [])
  await picker.locator("option:checked").filter({ hasText: /^Selected project unavailable$/ }).waitFor({ state: "attached" })
  assert(await button(page, "Create copy").isDisabled())

  const restoredDestination = await readProjectSettings(pool, destination)
  assert.equal(await setProjectArchived(pool, destination, restoredDestination.version, false), "saved")
  await button(page, "Refresh projects").click()
  await picker.locator("option:checked").filter({ hasText: /^Destination project fixture$/ }).waitFor({ state: "attached" })
  assert.equal(await request.inputValue(), requestId)
  assert.equal(await input.inputValue(), replacement)
  assert.equal(await dateInput.inputValue(), revisedDate)
  await button(page, "Create copy").click()
  await page.waitForURL(url => url.pathname.startsWith(`/workspace/${scope.organisationId}/projects/${destination.projectId}/contracts/`))
  const copyId = new URL(page.url()).pathname.split("/").at(-1)
  assert.equal(copyId, snapshotCopyId(requestId, destination.projectId))
  assert.notEqual(copyId, scope.contractId)
  assert.equal(await readContract(pool, { ...scope, contractId: copyId }), null)
  const copyScope = { ...destination, contractId: copyId }
  const copyUrl = page.url()
  const copy = await readContract(pool, copyScope)
  assert.equal(copy.title, "Independent field copy")
  assert.equal(copy.revision, 1)
  const copiedSnapshot = await nameContractSnapshot(pool, copyScope, { id: randomUUID(), revision: 1, name: "Copy baseline" })
  assert(copiedSnapshot)
  assert.deepEqual(await listContractNotes(pool, copyScope), [])
  assert.equal((await listSnapshotReviewRequests(pool, copyScope)).size, 0)
  assert.deepEqual(await listIntegrityRuns(pool, copyScope, copiedSnapshot.id), [])
  assert.equal((await listContractNotes(pool, scope))[0]?.body, privateNote)
  const sourceReview = (await listSnapshotReviewRequests(pool, scope)).get(snapshot.revision)
  assert.deepEqual([sourceReview?.outcome, sourceReview?.reason], ["returned", reviewReason])
  assert.equal((await listIntegrityRuns(pool, scope, snapshot.id))[0]?.status, "completed")
  assert.equal((await readSnapshotScheduleRegister(pool, { ...copyScope, snapshotId: copiedSnapshot.id })).links.length, 0)
  const originalSchedules = await listSchedulesOmittedFromCopy(pool, scope, [snapshot.id, unlinked.id])
  assert.deepEqual(originalSchedules.get(snapshot.id).map(item => item.snapshotId), [pinnedSchedule.id])
  assert.equal(originalSchedules.has(unlinked.id), false)
  assert.deepEqual(copy.governingLaw, initial.governingLaw)
  assert(copy.draft.order.every(id => !draft.order.includes(id)))
  assert.deepEqual(draftTextVariables(copy.draft).get(field.id), { ...field, value: replacement })
  const [newFirst, newSecond] = copy.draft.order
  const targets = references(copy.draft.clauses[newFirst])
  assert.equal(targets.length, 2)
  assert.equal(targets[0], newSecond)
  assert.notEqual(targets[1], removedClause)
  assert(!copy.draft.order.includes(targets[1]))
  const copiedLiteral = copy.draft.clauses[newFirst].content[0].content[1]
  assert.equal(copiedLiteral.text.trim(), literal)
  assert.deepEqual(copiedLiteral.marks, [{ type: "bold" }])
  assert.deepEqual(draftTextVariables(copy.draft).get(deliveryDate.id), { ...deliveryDate, value: revisedDate })
  assert.deepEqual(draftTextVariables((await readContract(pool, scope, 2)).draft).get(field.id), field)
  assert.equal(draftTextVariables((await readContract(pool, scope)).draft).get(field.id).value, "Later Contact")
  await page.getByTestId("canvas").getByText(replacement, { exact: true }).first().waitFor()
  assert.equal(await page.getByTestId("canvas").getByText(replacement, { exact: true }).count(), 2)

  assert.deepEqual(await readCopySubstitutions(pool, copyScope), [price])
  assert.deepEqual(await readCopySubstitutions(pool, { ...copyScope, actorId: colleague.id }), [])
  assert.deepEqual(await readCopySubstitutions(pool, scope), [])

  const warnings = parent => parent.getByRole("region", { name: "Unconfirmed substitutions", exact: true })
  const checkWarning = async parent => {
    const list = warnings(parent)
    await list.getByText(price.name, { exact: true }).waitFor()
    await list.getByText(price.value, { exact: false }).waitFor()
    assert.equal(await list.getByText(field.name, { exact: true }).count(), 0)
  }
  const docx = button(page, "Download DOCX draft")
  const reviewDialog = page.getByRole("dialog", { name: "Review substitutions before downloading", exact: true })
  const downloads = []
  page.on("download", download => downloads.push(download))
  await docx.click()
  await checkWarning(reviewDialog)
  await button(reviewDialog, "Back to the draft").click()
  await reviewDialog.waitFor({ state: "hidden" })
  await docx.focus()
  await docx.press("Enter")
  await checkWarning(reviewDialog)
  assert.equal(downloads.length, 0)
  const pending = page.waitForEvent("download")
  await button(reviewDialog, "Download with these values").click()
  const file = await pending
  const documentXml = execFileSync("unzip", ["-p", await file.path(), "word/document.xml"], { encoding: "utf8" })
  assert(documentXml.includes(price.value))
  assert(documentXml.includes(revisedDate))
  for (const privateText of ["Unconfirmed substitutions", privateNote, reviewReason, deliveryDate.value]) {
    assert(!documentXml.includes(privateText))
  }

  const preview = page.getByRole("dialog", { name: "Client preview", exact: true })
  await button(page, "Preview saved contract").click()
  await checkWarning(preview)
  const rendered = preview.frameLocator('iframe[title="Saved client document"]')
  await rendered.getByText(price.value, { exact: false }).first().waitFor()
  assert.equal(await rendered.getByText("Unconfirmed substitutions", { exact: true }).count(), 0)
  await button(preview, "Close client preview").click()

  const printUrl = copyUrl + "/versions/" + copiedSnapshot.id + "/print"
  await page.goto(printUrl)
  await checkWarning(page)
  const printed = page.frameLocator('iframe[title="Printable contract"]')
  await printed.getByText(price.value, { exact: false }).first().waitFor()
  assert.equal(await printed.getByText("Unconfirmed substitutions", { exact: true }).count(), 0)
  await page.getByRole("link", { name: "Download Word draft", exact: true }).waitFor()

  const revised = structuredClone(copy.draft)
  const revisedPrice = "750 GBP"
  revised.clauses[newSecond].content[0].content[2].attrs.value = revisedPrice
  assert.equal((await saveContract(pool, copyScope, { requestId: randomUUID(), base: 1, draft: revised })).status, "saved")
  const revisedSnapshot = await nameContractSnapshot(pool, copyScope, { id: randomUUID(), revision: 2, name: "Updated price" })
  assert(revisedSnapshot)
  await page.goto(copyUrl + "/versions/" + revisedSnapshot.id + "/print")
  await printed.getByText(revisedPrice, { exact: false }).first().waitFor()
  assert.equal(await warnings(page).count(), 0)
  await page.goto(printUrl)
  await checkWarning(page)

  await page.goto(copyUrl)
  const next = page.waitForEvent("download")
  await docx.click()
  const updatedXml = execFileSync("unzip", ["-p", await (await next).path(), "word/document.xml"], { encoding: "utf8" })
  assert(updatedXml.includes(revisedPrice))
  assert.equal(await reviewDialog.count(), 0)
  assert.deepEqual((await readContract(pool, scope, snapshot.revision)).draft, draft)
  assert.deepEqual((await readContract(pool, scope)).draft, current)

  const withoutPrice = structuredClone(revised)
  withoutPrice.clauses[newSecond].content[0].content.splice(2, 1)
  assert.equal((await saveContract(pool, copyScope, { requestId: randomUUID(), base: 2, draft: withoutPrice })).revision, 3)
  await page.reload()
  const latestPreview = button(page, "Preview saved contract")
  await latestPreview.click()
  await preview.getByText("Saved revision 3", { exact: true }).waitFor()
  assert.equal(await warnings(preview).count(), 0)
  await button(preview, "Close client preview").click()

  const carried = structuredClone(revised)
  carried.clauses[newSecond].content[0].content[2].attrs.value = price.value
  assert.equal((await saveContract(pool, copyScope, { requestId: randomUUID(), base: 3, draft: carried })).revision, 4)
  await page.reload()
  await latestPreview.click()
  await preview.getByText("Saved revision 4", { exact: true }).waitFor()
  await checkWarning(preview)

  const repeated = { snapshotId: snapshot.id, copyId: randomUUID(), title: "Retry-safe project copy", destinationProjectId: destination.projectId }
  const [submitted, retried] = await Promise.all([
    duplicateContractSnapshot(pool, scope, repeated), duplicateContractSnapshot(pool, scope, repeated),
  ])
  assert.equal(submitted?.id, repeated.copyId)
  assert.deepEqual(submitted, retried)
  assert.equal((await listContracts(pool, destination)).filter(contract => contract.id === repeated.copyId).length, 1)

  await page.goto(contract + "/versions")
  await quickCopy.getByText("Create a draft from this snapshot", { exact: true }).click()
  await quickCopy.getByLabel("New draft title", { exact: true }).fill("Quick copy in the source project")
  await button(quickCopy, "Create copy").click()
  await page.waitForURL(url => url.pathname === new URL(project).pathname + "/contracts/" + url.pathname.split("/").at(-1) && url.href !== contract)
  const localCopy = await readContract(pool, { ...scope, contractId: new URL(page.url()).pathname.split("/").at(-1) })
  assert.equal(localCopy?.title, "Quick copy in the source project")
  assert.equal(localCopy?.revision, 1)
  const quickScope = { ...scope, contractId: localCopy.id }
  assert.deepEqual(await readCopySubstitutions(pool, quickScope), [field, price, deliveryDate])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
