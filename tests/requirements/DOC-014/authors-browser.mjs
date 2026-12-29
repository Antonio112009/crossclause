// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot, readContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { listContractRevisions, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listSnapshotDisplayLabels, saveSnapshotDisplayLabel } from "../../../src/server/snapshot-display-labels.ts"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { chooseInsert } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const adminUrl = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(adminUrl.hostname, "127.0.0.1")
adminUrl.username = "postgres"
adminUrl.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminUrl.href })
const browser = await chromium.launch()
const scratch = await mkdtemp(join(tmpdir(), "crossclause-author-copy-"))

try {
  const page = await browser.newPage()
  const editor = await browser.newPage()
  for (const browserPage of [page, editor]) browserPage.setDefaultTimeout(7500)
  const button = (root, name) => root.getByRole("button", { name, exact: true })
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.getByLabel("Project name").fill("Version authors project")
  await button(page, "Create project").click()
  await page.getByRole("heading", { name: "Version authors project", level: 1 }).waitFor()
  const project = page.url()
  await page.getByLabel("Contract title", { exact: true }).fill("Synthetic version authors")
  await button(page, "Create blank draft").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = page.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  await page.goto(project + "/people")
  const invitee = { email: "editor@example.test", name: "History Editor", role: "editor", password }
  await registerColleague(page, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  await editor.goto(contract)

  const clause = editor.getByTestId("canvas").locator(".tiptap .clause-body p").first()
  await clause.click()
  const commit = editor.waitForResponse(response => response.request().method() === "POST" && response.url() === contract)
  const wording = "Synthetic evidence of the second author's work."
  await editor.keyboard.insertText(wording)
  assert((await commit).ok())
  await editor.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()

  const versions = contract + "/versions"
  await page.goto(versions)
  const history = page.getByRole("region", { name: "Version history" })
  const author = name => history.getByText(name, { exact: false })
  await author("Browser Owner (you)").waitFor()
  await author(invitee.name).waitFor()
  const { revisions } = await listContractRevisions(pool, scope)
  assert.deepEqual(revisions.map(({ revision, authorName }) => [revision, authorName]),
    [[2, invitee.name], [1, "Browser Owner"]])
  assert.notEqual(revisions[0].authorId, revisions[1].authorId)
  assert.equal(await history.getByRole("link", { name: "View changes saved in revision 1", exact: true }).count(), 0)

  const latest = (await readContract(pool, scope)).draft
  const laterWording = "Later agreement changes remain in the working draft."
  latest.clauses[latest.order[0]].content[0].content = [{ type: "text", text: laterWording }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: latest })).revision, 3)
  await page.reload()
  const changes = history.getByRole("link", { name: "View changes saved in revision 2", exact: true })
  await changes.click()
  const comparison = page.getByRole("region", { name: "Revision 1 compared with 2", exact: true })
  await comparison.getByText(wording, { exact: true }).waitFor()
  assert.equal(await comparison.getByText(laterWording, { exact: true }).count(), 0)
  assert.equal(await changes.getAttribute("aria-current"), "location")
  assert.equal((await readContract(pool, scope)).revision, 3)
  const fixedComparison = page.url()

  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Client draft" })
  assert(snapshot)
  const print = versions + "/" + snapshot.id + "/print"
  const preview = await page.request.get(print + "/content")
  assert.equal(preview.status(), 200)
  const html = await preview.text()
  assert(html.includes("Synthetic evidence of the second author"))
  assert(!html.includes(invitee.name) && !html.includes("Browser Owner"))
  const docx = await page.request.get(print + "/word")
  assert.equal(docx.status(), 200)
  const file = join(scratch, "client.docx")
  await writeFile(file, await docx.body())
  // Every export records its own creation time.
  const readWord = () => execFileSync("unzip", ["-p", file, "word/document.xml", "docProps/core.xml"], { encoding: "utf8" })
    .replace(/(<dcterms:(?:created|modified)[^>]*>)[^<]*/g, "$1")
  const content = readWord()
  assert(content.includes("Synthetic evidence of the second author"))
  assert(!content.includes(invitee.name) && !content.includes("Browser Owner"))

  await page.goto(versions)
  const snapshotCard = page.locator("#snapshot-" + snapshot.id)
  await editor.goto(versions)
  const stale = editor.locator("#snapshot-" + snapshot.id)
  await stale.getByText("Change display label", { exact: true }).click()
  await snapshotCard.getByText("Change display label", { exact: true }).click()
  await snapshotCard.getByLabel("Display label", { exact: true }).fill("Ready for review")
  await button(snapshotCard, "Save label").click()
  await snapshotCard.locator(".organisation-title > strong").getByText("Ready for review", { exact: true }).waitFor()
  await snapshotCard.getByText("Original snapshot name · Client draft", { exact: true }).waitFor()
  await snapshotCard.getByText("Label history", { exact: true }).click()
  await snapshotCard.locator("ol").getByText("Previous label · Client draft", { exact: true }).waitFor()
  await snapshotCard.locator("ol").getByText("Browser Owner", { exact: false }).waitFor()

  // The editor's form still holds the original label, so saving it asks for the latest one.
  await stale.getByLabel("Display label", { exact: true }).fill("Outdated label")
  await button(stale, "Save label").click()
  await stale.getByRole("alert").waitFor()
  await editor.reload()
  await stale.locator(".organisation-title > strong").getByText("Ready for review", { exact: true }).waitFor()

  const reader = await browser.newPage()
  reader.setDefaultTimeout(7500)
  await page.goto(project + "/people")
  const observer = { email: "label-reader@example.test", name: "Label Reader", role: "reader", password }
  await registerColleague(page, reader, observer)
  await enrolFirstSession(reader, { origin, ...observer })
  await reader.goto(versions)
  const readerCard = reader.locator("#snapshot-" + snapshot.id)
  await readerCard.getByText("Label history", { exact: true }).click()
  await readerCard.locator("ol").getByText("Previous label · Client draft", { exact: true }).waitFor()
  assert.equal(await readerCard.getByText("Change display label", { exact: true }).count(), 0)

  const editorScope = { ...scope, actorId: revisions[0].authorId }
  const ownerRequest = { snapshotId: snapshot.id, requestId: randomUUID(), base: 1, label: "Owner review label" }
  const editorRequest = { snapshotId: snapshot.id, requestId: randomUUID(), base: 1, label: "Editor review label" }
  const [ownerResult, editorResult] = await Promise.all([
    saveSnapshotDisplayLabel(pool, scope, ownerRequest),
    saveSnapshotDisplayLabel(pool, editorScope, editorRequest),
  ])
  assert.deepEqual([ownerResult, editorResult].sort(), ["conflict", "saved"])
  const winner = ownerResult === "saved" ? { scope, request: ownerRequest } : { scope: editorScope, request: editorRequest }
  assert.equal(await saveSnapshotDisplayLabel(pool, winner.scope, winner.request), "saved")
  const labels = (await listSnapshotDisplayLabels(pool, scope)).get(snapshot.id)
  assert.deepEqual(labels.map(item => [item.version, item.label, item.author]), [
    [2, winner.request.label, winner.scope.actorId === scope.actorId ? "Browser Owner" : invitee.name],
    [1, "Ready for review", "Browser Owner"],
  ])
  await assert.rejects(withOrganisationWrite(pool, scope, client =>
    client.query("UPDATE crossclause.snapshot_display_label SET label = 'Synthetic overwrite'")
  ), error => error.code === "42501")
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.deepEqual(await readContractSnapshot(pool, scope, snapshot.id), snapshot)
  assert.equal(await (await page.request.get(print + "/content")).text(), html)
  await writeFile(file, await (await page.request.get(print + "/word")).body())
  assert.equal(readWord(), content)

  // Insert the chosen label into the draft, then change it again.
  const offered = await page.request.get(versions + "/labels")
  assert.deepEqual((await offered.json()).map(option => option.label), [winner.request.label])
  assert.equal((await reader.request.get(versions + "/labels")).status(), 404)
  await page.goto(contract)
  const canvas = page.getByTestId("canvas")
  await canvas.locator(".tiptap .clause-body p").first().click()
  await chooseInsert(page, "Text variable")
  const form = page.getByRole("dialog", { name: "Insert text variable", exact: true })
  await form.getByLabel("Variable name", { exact: true }).fill("Issued version")
  await button(form, "Load saved version labels").click()
  await form.getByLabel("Saved version label", { exact: true }).selectOption({ label: "Revision 2 · " + winner.request.label })
  await button(form, "Insert variable").click()
  await canvas.getByText(winner.request.label, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  assert.equal(await saveSnapshotDisplayLabel(pool, scope, {
    snapshotId: snapshot.id, requestId: randomUUID(), base: 2, label: "Later label",
  }), "saved")
  await page.reload()
  await canvas.getByText(winner.request.label, { exact: true }).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 4)

  await page.goto(project + "/people")
  await button(page, "Remove access for " + invitee.name).click()
  await button(page, "Remove access for " + invitee.name).waitFor({ state: "hidden" })
  assert.equal((await editor.request.get(versions)).status(), 404)
  assert.equal((await editor.request.get(fixedComparison)).status(), 404)
  assert.equal(await saveSnapshotDisplayLabel(pool, editorScope, {
    snapshotId: snapshot.id, requestId: randomUUID(), base: 3, label: "Revoked actor",
  }), "unavailable")
  assert.equal((await listSnapshotDisplayLabels(pool, editorScope)).size, 0)
  await page.goto(versions)
  await author(invitee.name).waitFor()

  // Replay the upgrade that added recorded names, then roll the disposable database back.
  const upgrade = await readFile("db/migrations/0025_revision_author_names.sql", "utf8")
  const client = await admin.connect()
  try {
    await client.query("BEGIN")
    await client.query(`
      DROP TRIGGER revision_capture_author ON crossclause.contract_revision;
      DROP FUNCTION crossclause.capture_revision_author();
      ALTER TABLE crossclause.contract_revision DROP COLUMN author_name CASCADE;
      SET LOCAL ROLE crossclause_migrator;
    `)
    await client.query(upgrade)
    await client.query("RESET ROLE")
    const { rows } = await client.query(
      "SELECT revision, created_by, author_name FROM crossclause.contract_revision WHERE contract_id = $1 ORDER BY revision", [contractId])
    assert.deepEqual(rows.map(row => [row.revision, row.created_by, row.author_name]), [
      [1, scope.actorId, "Browser Owner"], [2, editorScope.actorId, invitee.name], [3, scope.actorId, "Browser Owner"],
      [4, scope.actorId, "Browser Owner"],
    ])
  } finally {
    await client.query("ROLLBACK")
    client.release()
  }
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end(), rm(scratch, { recursive: true, force: true })])
}
