// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readClauseRationale, recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const wording = days => "The client pays each invoice within " + days + " days."

try {
  const [organisation] = await listOrganisations(pool, actorId)
  assert(organisation)
  const organisationId = organisation.id
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic payment project"))
  assert(await createContract(pool, scope, "Synthetic payment agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [clause, services, untouched] = draft.order
  let revision = 1
  async function save(target, text) {
    draft.clauses[target].content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: revision, draft })).status, "saved")
    revision += 1
  }
  const project = `${origin}/workspace/${organisationId}/projects/${scope.projectId}`
  const contract = project + "/contracts/" + scope.contractId
  await save(clause, wording(14))
  await save(clause, wording(30))
  await save(services, "The supplier reports progress each month.")

  const pages = {}
  for (const role of ["owner", "editor", "reviewer", "reader"]) {
    pages[role] = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    pages[role].setDefaultTimeout(7500)
  }
  const { owner, editor, reviewer, reader } = pages
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.goto(project + "/people")
  for (const role of ["editor", "reviewer", "reader"]) {
    const account = { name: "Payment " + role, email: `payment-${role}@example.test`, role, password }
    await registerColleague(owner, pages[role], account)
    await enrolFirstSession(pages[role], { origin, ...account })
  }

  // The mark stays on the save that changed the clause after a later save elsewhere. Starting text has no mark.
  const panel = page => page.getByRole("region", { name: "Clause rationale", exact: true })
  const missing = number => "The change in revision " + number + " has no recorded reason."
  const untouchedRationale = editor.waitForResponse(response => response.url().includes("/rationale/recent?") &&
    new URL(response.url()).searchParams.get("clause") === untouched)
  await editor.goto(contract + "?clause=" + untouched)
  assert.deepEqual(await (await untouchedRationale).json(), { missing: null, entries: [] })
  await panel(editor).getByRole("link", { name: "Open clause rationale", exact: true }).waitFor()
  assert.equal(await panel(editor).getByText(/has no recorded reason/).count(), 0)
  await editor.goto(contract + "/rationale?revision=1&clause=" + clause)
  await editor.getByText("Add rationale", { exact: true }).click()
  assert.deepEqual(await editor.getByLabel("Decision", { exact: true }).locator("option").allInnerTexts(),
    ["Wording kept", "Recommendation declined"])
  await editor.goto(contract + "?clause=" + clause)
  await panel(editor).getByText(missing(3), { exact: true }).waitFor()
  await panel(editor).getByRole("link", { name: "Open clause rationale", exact: true }).click()
  await editor.getByRole("heading", { name: "Saved wording · Revision 4", exact: true }).waitFor()
  await editor.getByRole("status").getByText(missing(3), { exact: false }).waitFor()

  // An editor explains that earlier save from the current clause.
  const add = async () => {
    await editor.getByText("Add rationale", { exact: true }).click()
    return editor.locator("details").filter({ has: editor.getByText("Add rationale", { exact: true }) })
  }
  const first = "The client prefers a longer payment period."
  let form = await add()
  const reason = form.getByLabel("Reason", { exact: true })
  await button(form, "Save rationale").click()
  assert.equal(await reason.evaluate(field => field.validity.valueMissing), true)
  await reason.fill("   ")
  await button(form, "Save rationale").click()
  await form.getByRole("alert").getByText("Enter a reason and a reference for each source you include.", { exact: true }).waitFor()
  await reason.fill(first)
  assert.equal(await form.getByLabel("Decision", { exact: true }).inputValue(), "change")
  await form.getByText("Sources (optional)", { exact: true }).click()
  await form.getByLabel("Source reference", { exact: true }).fill("Client call notes")
  await button(form, "Save rationale").click()
  const entries = editor.locator("li.clause-note")
  const entry = text => entries.filter({ has: editor.getByText(text, { exact: true }) })
  await entry(first).getByRole("link", { name: "Open revision 3", exact: true }).waitFor()
  await entry(first).getByText("Client call notes", { exact: true }).waitFor()
  assert.equal(new URL(editor.url()).searchParams.get("revision"), "4")
  assert.equal(await editor.getByText(/has no recorded reason/).count(), 0)
  assert.equal((await readClauseRationale(pool, scope, { clause, revision: 4 })).missing, null)

  // The earlier change to 14 days keeps its mark in its own revision.
  assert.equal((await readClauseRationale(pool, scope, { clause, revision: 2 })).missing, 2)
  await editor.goto(contract + "/rationale?revision=2&clause=" + clause)
  await editor.getByText("This clause change has no recorded reason.", { exact: true }).waitFor()

  // A later legal review reverses the period. Both reasons stay with their dates, newest first.
  await save(clause, wording(14))
  const reversed = "Legal review restored the shorter period."
  await editor.goto(contract + "/rationale?clause=" + clause)
  await editor.getByText("This clause change has no recorded reason.", { exact: true }).waitFor()
  form = await add()
  await form.getByLabel("Reason", { exact: true }).fill(reversed)
  await button(form, "Save rationale").click()
  await entry(reversed).waitFor()
  const declined = "The team declined a fixed late fee as too rigid."
  form = await add()
  await form.getByLabel("Decision", { exact: true }).selectOption("declined")
  await form.getByLabel("Reason", { exact: true }).fill(declined)
  await button(form, "Save rationale").click()
  await entry(declined).getByRole("heading", { name: "Recommendation declined", exact: true }).waitFor()
  assert.deepEqual(await entries.locator("> p.clause-note-body").allInnerTexts(), [declined, reversed, first])
  assert.equal((await entries.locator("time").allInnerTexts()).filter(time => /\d{4}.* UTC$/.test(time)).length, 3)

  // A colleague replaces the entry while its correction form is open.
  await entry(declined).getByText("Correct or supersede", { exact: true }).click()
  const stored = (await readClauseRationale(pool, scope, { clause, revision })).entries[0]
  const corrected = "The team declined the late fee and kept statutory interest."
  assert.equal(await recordClauseRationale(pool, scope, { id: randomUUID(), replaces: stored.id, clause, revision,
    outcome: "declined", reason: corrected, sources: [] }), "saved")
  await entry(declined).getByLabel("Reason", { exact: true }).fill("A competing correction.")
  await button(entry(declined), "Save rationale").click()
  await entry(declined).getByRole("alert")
    .getByText("This entry has changed. Reopen its history before editing.", { exact: true }).waitFor()

  // The panel shows the three newest entries to a reviewer and nothing to a reader.
  await reviewer.goto(contract + "?clause=" + clause)
  await panel(reviewer).getByText(corrected, { exact: true }).waitFor()
  assert.deepEqual(await panel(reviewer).locator(".clause-note-body").allInnerTexts(), [corrected, declined, reversed])
  assert.equal(await panel(reviewer).getByText("Earlier entry", { exact: true }).count(), 1)
  await panel(reviewer).getByText(/^Payment editor · .* UTC$/).first().waitFor()
  const recent = `${contract}/rationale/recent?clause=${clause}&revision=${revision}`
  await reader.goto(contract + "?clause=" + clause)
  await reader.getByTestId("canvas").getByText(wording(14), { exact: true }).waitFor()
  assert.equal(await panel(reader).count(), 0)
  assert.equal((await reader.request.get(recent)).status(), 404)
  assert.equal(await readClauseRationale(pool, { ...scope, contractId: randomUUID() }, { clause, revision }), null)

  // A failed refresh removes earlier entries until access is confirmed again.
  await editor.goto(contract + "?clause=" + clause)
  await panel(editor).getByText(corrected, { exact: true }).waitFor()
  await editor.route("**/rationale/recent?**", route => route.fulfill({ status: 503 }))
  await editor.evaluate(() => window.dispatchEvent(new Event("focus")))
  await panel(editor).getByRole("status").getByText("Clause rationale could not be loaded.", { exact: true }).waitFor()
  assert.equal(await panel(editor).getByText(corrected, { exact: true }).count(), 0)
  await editor.unroute("**/rationale/recent?**")
  await editor.evaluate(() => window.dispatchEvent(new Event("focus")))
  await panel(editor).getByText(corrected, { exact: true }).waitFor()

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  await reviewer.reload()
  await panel(reviewer).getByText(corrected, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
