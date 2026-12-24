// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { decideClauseProposals } from "../../../src/server/clause-proposal-decisions.ts"
import { disposeClauseProposal } from "../../../src/server/clause-proposal-dispositions.ts"
import { readClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const paragraph = content => ({ type: "doc", content: [{ type: "paragraph", content }] })
const clause = "definitions"
const text = "The supplier will respond to a request during normal UK working hours."

const wordingOf = contract => contract.draft.clauses[clause].content[0].content[0].text

async function savedWith(scope, ending) {
  for (let attempt = 0; attempt < 75; attempt++) {
    const contract = await readContract(pool, scope)
    if (wordingOf(contract).endsWith(ending)) return contract
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.fail(`The draft was not saved with ${ending}`)
}

try {
  const [organisation] = await listOrganisations(pool, actorId)
  assert(organisation)
  const organisationId = organisation.id
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const order = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Framework terms"))
  assert(await createProject(pool, order, order.projectId, "Confidential orders"))
  assert(await createContract(pool, scope, "Synthetic framework"))
  assert(await createContract(pool, order, "Secret order"))
  const draft = readDraft(null)
  draft.clauses[clause] = paragraph([{ type: "text", text }])
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")

  // Another contract refers to the clause from a project that only the owner can open.
  const link = { id: randomUUID(), projectId: scope.projectId, contractId: scope.contractId, revision: 2, clause,
    relationship: "cross-reference", wording: "clause 1 of the framework" }
  assert(await linkContractClause(pool, order, link))
  const referring = readDraft(null)
  referring.clauses.payment = paragraph([{ type: "text", text: "Hours follow " },
    { type: "textVariable", attrs: { ...referenceVariable(link.id, link.wording) } }])
  assert.equal((await saveContract(pool, order, { requestId: randomUUID(), base: 1, draft: referring })).status, "saved")

  async function propose(actor, original, replacement, revision = 2, wording = text) {
    const id = randomUUID()
    const from = wording.indexOf(original) + 1
    const result = await recordClauseProposal(pool, actor, { id, clause, revision, range: { from, to: from + original.length },
      original, replacement, reason: "Reason for " + original, expectedEffect: "Clearer service terms.", scenario: "", sources: [] })
    assert.equal(result.status, "saved")
    return result
  }

  const pages = {}
  for (const role of ["owner", "editor", "reviewer"]) {
    pages[role] = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    pages[role].setDefaultTimeout(7500)
  }
  const { owner, editor, reviewer } = pages
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  const project = `${origin}/workspace/${organisationId}/projects/${scope.projectId}`
  const contract = project + "/contracts/" + scope.contractId
  const proposals = contract + "/proposals?clause=" + clause
  await owner.goto(project + "/people")
  for (const role of ["editor", "reviewer"]) {
    const account = { name: "Framework " + role, email: `framework-${role}@example.test`, role, password }
    await registerColleague(owner, pages[role], account)
    await enrolFirstSession(pages[role], { origin, ...account })
  }
  const access = await listProjectAccess(pool, scope)
  const actor = role => ({ ...scope, actorId: access.find(person => person.role === role).id })

  const supplier = await propose(actor("editor"), "supplier", "contractor")
  const overlapping = await propose(actor("editor"), "supplier will", "provider shall")

  // The owner sees the other contract. Colleagues without access to it learn nothing about it.
  const contracts = page => page.getByRole("region", { name: "Other contracts that refer to this clause", exact: true })
  await owner.goto(proposals)
  assert.equal(await contracts(owner).getByRole("link", { name: /^Secret order · Confidential orders · 4 / }).getAttribute("href"),
    `/workspace/${organisationId}/projects/${order.projectId}/contracts/${order.contractId}?clause=payment`)
  const item = (page, { number }) => page.locator("#proposal-" + number)
  for (const page of [editor, reviewer]) {
    await page.goto(proposals)
    await item(page, supplier).getByText("Judgement", { exact: false }).waitFor()
    assert.equal(await contracts(page).count(), 0)
    assert.doesNotMatch(await page.locator("body").innerText(), /Secret order|Confidential orders|could not be checked/)
  }

  // A reviewer reads the history but cannot decide, close or record a proposal.
  assert.equal(await reviewer.getByLabel(/^Decision for proposal/).count(), 0)
  assert.equal(await reviewer.getByRole("link", { name: /^Manage proposal/ }).count(), 0)
  await reviewer.goto(proposals + "&revision=2&from=5&to=13")
  await item(reviewer, supplier).waitFor()
  assert.equal(await button(reviewer, "Save proposal").count(), 0)
  assert.deepEqual(await decideClauseProposals(pool, actor("reviewer"), { batchId: randomUUID(), revision: 2,
    choices: [{ id: supplier.id, status: "accepted" }] }), { status: "unavailable" })
  assert.equal(await disposeClauseProposal(pool, actor("reviewer"), { id: supplier.id, requestId: randomUUID(),
    outcome: "withdrawn", successor: null, reason: "Not allowed." }), "unavailable")
  assert.deepEqual(await decideClauseProposals(pool, actor("editor"), { batchId: randomUUID(), revision: 2,
    choices: [{ id: supplier.id, status: "rejected", reason: " " }] }), { status: "invalid" })

  // Overlapping proposals are named before anything is confirmed.
  async function review(choices) {
    for (const [{ number }, status] of choices) await editor.getByLabel("Decision for proposal " + number, { exact: true }).selectOption(status)
    await button(editor, "Review selected decisions").click()
  }
  const confirm = () => button(editor.getByRole("region", { name: "Confirm proposal decisions" }), "Confirm decisions")
  await editor.goto(proposals)
  await review([[supplier, "accepted"], [overlapping, "accepted"]])
  await editor.getByRole("alert").getByText("Proposals 1, 2 edit overlapping text. Review these selections.", { exact: true }).waitFor()
  assert.equal(await confirm().count(), 0)
  await editor.goto(proposals)
  await review([[supplier, "held"]])
  await confirm().click()
  await item(editor, supplier).getByText("Held", { exact: true }).waitFor()

  // A held proposal stays on the sheet until the view or the draft changes.
  await editor.goto(contract + "?clause=" + clause)
  const canvas = editor.getByTestId("canvas")
  const open = editor.getByRole("region", { name: "Open wording proposals", exact: true })
  const show = button(open, "Show proposal 1 on sheet")
  const highlight = canvas.locator('mark[data-proposal="1"]')
  await open.getByText("Held", { exact: true }).waitFor()
  await show.click()
  assert.equal(await highlight.textContent(), "supplier")
  await button(editor, "View · Write").click()
  await editor.getByRole("menuitemradio", { name: "Read", exact: true }).click()
  await highlight.waitFor({ state: "detached" })
  await button(editor, "View · Read").click()
  await editor.getByRole("menuitemradio", { name: "Write", exact: true }).click()
  await show.waitFor()
  assert.equal(await highlight.count(), 0)
  await show.click()
  await highlight.waitFor()
  await editor.waitForFunction(() => document.activeElement?.matches('mark[data-proposal="1"]'))
  const end = await canvas.locator('[data-clause="definitions"] p').evaluate(paragraph => {
    const range = document.createRange()
    range.selectNodeContents(paragraph)
    const { right, bottom } = range.getBoundingClientRect()
    return { x: right + 3, y: bottom - 6 }
  })
  await editor.mouse.click(end.x, end.y)
  await editor.waitForFunction(position => {
    const { editor: { isFocused, state } } = document.querySelector(".tiptap")
    return isFocused && state.selection.from === position
  }, text.length + 2)
  // The editor moves the browser caret shortly after it regains focus, so type at a human pace.
  await editor.waitForTimeout(300)
  await editor.keyboard.type(" Promptly.")
  await highlight.waitFor({ state: "detached" })
  const edited = await savedWith(scope, " Promptly.")

  // The edited clause points back to the original proposal, which needs a refreshed one.
  await open.getByText("The wording has changed. Open the original proposal to review it.", { exact: true }).first().waitFor()
  assert.equal(await show.count(), 0)
  await open.getByRole("link", { name: "Proposal 1", exact: true }).click()
  await item(editor, supplier).locator("del").getByText("supplier", { exact: true }).waitFor()
  await editor.goto(proposals)
  await review([[supplier, "accepted"]])
  await editor.getByRole("alert").getByText("Reopen proposals 1. Their clause text or status has changed.", { exact: true }).waitFor()
  const wording = wordingOf(edited)
  assert.equal(wording, text + " Promptly.")
  const refreshed = await propose(actor("editor"), "supplier", "contractor", edited.revision, wording)
  assert.equal(await disposeClauseProposal(pool, actor("editor"), { id: supplier.id, requestId: randomUUID(),
    outcome: "superseded", successor: refreshed.number, reason: "Refreshed against the current wording." }), "saved")
  await editor.goto(proposals)
  await review([[refreshed, "accepted"]])
  await confirm().click()
  await item(editor, refreshed).getByText("Accepted", { exact: true }).waitFor()
  const applied = await readContract(pool, scope)
  assert.equal(applied.revision, edited.revision + 1)
  assert.equal(wordingOf(applied), wording.replace("supplier", "contractor"))
  const { entries } = await readClauseProposals(pool, scope, { clause })
  assert.deepEqual(entries.map(({ number, status }) => [number, status]),
    [[refreshed.number, "accepted"], [overlapping.number, "proposed"], [supplier.number, "superseded"]])

  // Older proposals stay reachable from the inspector and the history.
  const current = wordingOf(applied)
  for (let index = 0; index < 15; index++) await propose(actor("editor"), "request", "query " + index, applied.revision, current)
  await editor.goto(contract + "?clause=" + clause)
  await open.getByRole("link", { name: "Proposal 18", exact: true }).waitFor()
  assert.equal(await open.getByRole("link", { name: "Proposal 2", exact: true }).count(), 0)
  await button(open, "Older proposals").click()
  await open.getByRole("link", { name: "Proposal 2", exact: true }).waitFor()
  await reviewer.goto(proposals)
  await item(reviewer, { number: 18 }).waitFor()
  assert.equal(await item(reviewer, supplier).count(), 0)
  await reviewer.getByRole("link", { name: "Older proposals", exact: true }).click()
  await item(reviewer, supplier).getByText("Superseded", { exact: true }).waitFor()

  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  await reviewer.goto(proposals)
  await item(reviewer, { number: 18 }).waitFor()
  assert.equal((await decideClauseProposals(pool, actor("editor"), { batchId: randomUUID(), revision: applied.revision,
    choices: [{ id: overlapping.id, status: "held" }] })).status, "unavailable")
} finally {
  await Promise.all([browser.close(), pool.end()])
}
