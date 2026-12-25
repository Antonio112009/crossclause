// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { listDraftingDecisions, recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (page, name) => page.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const answer = "Private note about out-of-scope training."
const existing = "The original scope stays in place."
const intervening = "A colleague added approved support terms."
const wording = ["Training is outside the scope of the Services.", "The parties can agree training separately."]

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const owner = await context.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = {
    organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic wording project"))
  assert(await createContract(pool, scope, "Synthetic wording agreement", { id: "sow", version: 1 }))
  const contract = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const { draft } = await readContract(pool, scope)
  const clause = draft.order.find(id => draft.clauses[id].attrs.title === "Scope and deliverables")
  assert(clause)
  draft.clauses[clause].content = [paragraph(existing)]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert.equal(await recordDraftingDecision(pool, scope, {
    id: randomUUID(), replaces: null, revision: 2, question: "scope-exclusions", state: "answered", body: answer,
  }), "saved")
  const [recorded] = await listDraftingDecisions(pool, scope)

  await owner.goto(contract + "?clause=" + clause)
  const canvas = owner.getByTestId("canvas")
  const target = canvas.locator(`[data-clause="${clause}"]`)
  const saved = owner.locator(".drafting-questions-more").filter({ hasText: "Saved decisions (1)" })
  await openPanelTab(owner, "Questions")
  await saved.getByText("Saved decisions (1)", { exact: true }).click()
  const open = button(saved, "Preview wording")
  const dialog = owner.getByRole("dialog", { name: "Preview wording", exact: true })
  const field = dialog.getByLabel("Wording to insert", { exact: true })
  await open.click()
  await dialog.getByText(/Scope and deliverables.*client copy/).waitFor()
  assert.equal(await field.inputValue(), answer)
  await field.fill("This cancelled wording must not be added.")
  await owner.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
  assert.deepEqual((await readContract(pool, scope)).draft, draft)
  assert.equal(await open.evaluate(node => node === document.activeElement), true)

  await open.click()
  assert.equal(await field.inputValue(), answer)
  await field.fill(wording.join("\n"))
  const changed = structuredClone(draft)
  changed.clauses[clause].content.push(paragraph(intervening))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: changed })).revision, 3)
  await target.getByText(intervening, { exact: true }).waitFor({ state: "attached" })
  await button(dialog, "Insert wording").click()
  await dialog.getByRole("alert").getByText(/The clause or answer changed/).waitFor()
  assert.deepEqual((await readContract(pool, scope)).draft, changed)
  await button(dialog, "Cancel wording preview").click()
  await dialog.waitFor({ state: "hidden" })

  await open.click()
  await field.fill(wording.join("\n"))
  await button(dialog, "Insert wording").click()
  await dialog.waitFor({ state: "hidden" })
  await target.getByText(wording[1], { exact: true }).waitFor()
  assert.deepEqual(await target.locator("p").allTextContents(), [existing, intervening, ...wording])
  await owner.getByRole("status").filter({ hasText: /^Saved.*UTC/ }).waitFor()
  const revision = await readContract(pool, scope)
  assert.equal(revision.revision, 4)
  assert.deepEqual(await listDraftingDecisions(pool, scope), [recorded])
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Reviewed wording" })
  assert(snapshot)
  const preview = await context.newPage()
  await preview.goto(contract + "/versions/" + snapshot.id + "/print/content")
  await preview.getByText(wording[0], { exact: true }).waitFor()
  assert.equal(await preview.getByText(answer, { exact: true }).count(), 0)
  await preview.close()

  await button(owner, "Undo").click()
  await target.getByText(wording[1], { exact: true }).waitFor({ state: "hidden" })
  assert.deepEqual(await target.locator("p").allTextContents(), [existing, intervening])
  assert.deepEqual(await listDraftingDecisions(pool, scope), [recorded])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
