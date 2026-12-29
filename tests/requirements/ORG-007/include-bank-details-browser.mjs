// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeCompanyBankAccess, listCompanyBankViewPermissions, saveCompanyBankDetails } from "../../../src/server/company-bank-details.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId } = process.env
const browser = await chromium.launch()
const pool = new Pool({ connectionString: db })
const output = await mkdtemp(join(tmpdir(), "crossclause-bank-insertion-"))
const button = (page, name) => page.getByRole("button", { name, exact: true })
const instructions = "Synthetic payee RowanCurrentAccount\n\nSynthetic routing reference 0042"

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID() }
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const settings = contract + "/settings"
  const paymentPath = settings + "/payment-instructions"
  const bankPath = workspace + "/bank-details"
  assert(await createProject(pool, scope, scope.projectId, "Payment instructions project"))
  assert(await createContract(pool, scope, "Synthetic payments agreement"))
  const hidden = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, hidden, hidden.projectId, "Unshared payment project"))
  assert(await createContract(pool, hidden, "Unshared payment agreement"))
  const hiddenPreview = workspace + "/projects/" + hidden.projectId + "/contracts/" + hidden.contractId + "/settings/payment-instructions"
  const other = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Other payments organisation"))
  const first = await readContract(pool, scope)
  const payment = "clause-" + randomUUID()
  const draftWithPayment = { order: [...first.draft.order, payment], clauses: {
    ...first.draft.clauses,
    [payment]: { type: "doc", attrs: { title: "Payment" }, content: [{ type: "paragraph",
      content: [{ type: "text", text: "Payment is due on receipt." }] }] },
  } }
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft: draftWithPayment })).revision, 2)
  assert.equal(await saveCompanyBankDetails(pool, scope, {
    base: 0, requestId: randomUUID(), instructions: "Synthetic previous account RowanPreviousAccount",
  }), "saved")

  const colleague = { email: "payment-drafting-editor@example.test", name: "Synthetic payment editor", role: "editor", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const member = (await listProjectAccess(pool, scope)).find(row => row.email === colleague.email)
  assert(member)
  const editorScope = { ...scope, actorId: member.id }
  const change = async (permission, allowed) => {
    const current = (await listCompanyBankViewPermissions(pool, scope, permission)).find(row => row.id === member.id)
    return changeCompanyBankAccess(pool, scope, { ...current, allowed, permission, requestId: randomUUID() })
  }

  assert.equal(await change("view", true), true)
  assert.equal((await editor.request.get(bankPath)).status(), 200)
  assert.equal((await editor.request.get(paymentPath)).status(), 404)
  const attempt = { requestId: randomUUID(), base: 2, bankDetails: { version: 1, clause: payment } }
  assert.deepEqual(await saveContract(pool, editorScope, attempt), { status: "unavailable" })
  const grant = (await listCompanyBankViewPermissions(pool, scope, "include")).find(row => row.id === member.id)
  assert.equal(await changeCompanyBankAccess(pool, editorScope, { ...grant, allowed: true, permission: "include", requestId: randomUUID() }), false)

  await owner.goto(bankPath)
  await owner.getByText(`Grant inclusion permission to ${colleague.name}`, { exact: true }).click()
  await button(owner, "Grant inclusion permission").click()
  await owner.getByText("Can include details with viewing access", { exact: true }).waitFor()
  assert.equal((await editor.request.get(hiddenPreview)).status(), 404)
  assert.deepEqual(await saveContract(pool, { ...hidden, actorId: member.id }, attempt), { status: "unavailable" })
  assert.deepEqual(await saveContract(pool, other, attempt), { status: "unavailable" })

  await editor.goto(settings)
  const [preview] = await Promise.all([
    editor.context().waitForEvent("page"),
    editor.getByRole("link", { name: "Preview and include bank details (opens in a new tab)", exact: true }).click(),
  ])
  preview.setDefaultTimeout(7500)
  await preview.waitForURL(paymentPath)
  assert.equal(editor.url(), settings)
  await preview.getByText("Synthetic previous account RowanPreviousAccount", { exact: true }).waitFor()
  const confirm = async () => {
    await preview.getByLabel("Choose the receiving clause", { exact: true }).selectOption(payment)
    await preview.getByRole("checkbox").check()
    await button(preview, "Confirm and add payment instructions").click()
  }
  assert.equal(await saveCompanyBankDetails(pool, scope, { base: 1, requestId: randomUUID(), instructions }), "saved")
  const chat = data => editor.request.post(contract + "/chat", { data, headers: { origin } })
  const opened = await chat({ action: "open" })
  assert.equal(opened.status(), 200)
  const [conversation] = await opened.json()
  async function quotePayment(revision) {
    const reply = await chat({ action: "send", id: randomUUID(), conversation: conversation.id,
      text: "Show the saved payment clause", clause: payment, revision })
    assert.equal(reply.status(), 200)
    const answer = (await reply.json()).messages.at(-1)
    assert.equal(answer.role, "assistant")
    assert.deepEqual(answer.passages.map(passage => [passage.clause, passage.revision]), [[payment, revision]])
    return answer.text
  }
  async function clientWord(snapshot) {
    const word = await owner.request.get(`${contract}/versions/${snapshot.id}/print/word`)
    assert.equal(word.status(), 200)
    const file = join(output, snapshot.id + ".docx")
    await writeFile(file, await word.body())
    return execFileSync("unzip", ["-p", file, "word/document.xml"], { encoding: "utf8" })
  }
  const before = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Before payment instructions" })
  assert(before)
  for (const wording of [await quotePayment(2), await clientWord(before)]) {
    assert.match(wording, /Payment is due on receipt/)
    assert.doesNotMatch(wording, /RowanPreviousAccount|RowanCurrentAccount|Synthetic routing reference 0042/)
  }
  await confirm()
  await preview.getByRole("alert").getByText(/The saved draft or bank details changed/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)

  await preview.goto(paymentPath)
  assert.equal(await change("include", false), true)
  await confirm()
  await preview.getByRole("alert").getByText(/The selected wording or permission is unavailable/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.equal((await editor.request.get(bankPath)).status(), 200)
  assert.equal(await change("include", true), true)
  assert.equal(await change("view", false), true)
  assert.equal((await editor.request.get(paymentPath)).status(), 404)
  assert.equal(await change("view", true), true)

  await preview.goto(paymentPath)
  const changedDraft = structuredClone(draftWithPayment)
  changedDraft.clauses[first.draft.order[0]].content.push({ type: "paragraph", content: [{ type: "text", text: "Existing edit in another clause." }] })
  assert.equal((await saveContract(pool, scope, { base: 2, requestId: randomUUID(), draft: changedDraft })).revision, 3)
  await confirm()
  await preview.getByRole("alert").getByText(/The saved draft or bank details changed/).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 3)

  await preview.goto(paymentPath)
  await preview.getByText("Bank details version 2", { exact: true }).waitFor()
  await confirm()
  await preview.waitForURL(contract + "?clause=" + payment)
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 4)
  assert.deepEqual(saved.draft.clauses[first.draft.order[0]], changedDraft.clauses[first.draft.order[0]])
  assert.deepEqual(saved.draft.clauses[payment].content.map(block => block.content?.[0]?.text ?? ""), [
    "Payment is due on receipt.", "Synthetic payee RowanCurrentAccount", "", "Synthetic routing reference 0042",
  ])
  const { rows } = await withOrganisationRead(pool, scope, client => client.query(`
    SELECT request_id, created_by, bank_details_version, bank_details_clause FROM crossclause.contract_revision
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND bank_details_version IS NOT NULL
  `, [scope.organisationId, scope.projectId, scope.contractId]))
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].created_by, rows[0].bank_details_version, rows[0].bank_details_clause], [member.id, 2, payment])
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Contains approved payment wording" })
  assert(snapshot)
  assert.equal(await saveCompanyBankDetails(pool, scope, { base: 2, requestId: randomUUID(), instructions: "Synthetic replacement RowanRotatedAccount" }), "saved")
  const retry = { requestId: rows[0].request_id, base: 3, bankDetails: { version: 2, clause: payment } }
  assert.equal((await saveContract(pool, editorScope, retry)).revision, 4)
  const mismatchedRetry = await saveContract(pool, editorScope, { ...retry, bankDetails: { ...retry.bankDetails, clause: first.draft.order[0] } })
  assert.deepEqual(mismatchedRetry, { status: "conflict", revision: 4 })
  for (const wording of [await quotePayment(4), await clientWord(snapshot)]) {
    assert.match(wording, /RowanCurrentAccount/)
    assert.match(wording, /Synthetic routing reference 0042/)
    assert.doesNotMatch(wording, /RowanPreviousAccount|RowanRotatedAccount/)
  }

  assert.equal(await change("include", false), true)
  await assert.rejects(withOrganisationWrite(pool, editorScope, client => client.query(`
    INSERT INTO crossclause.contract_revision (organisation_id, project_id, contract_id, revision, request_id, created_by,
      draft, bank_details_version, bank_details_clause)
    SELECT organisation_id, project_id, contract_id, revision + 1, $4, $5, draft, $6, $7
    FROM crossclause.contract_revision WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, 4)
  `, [scope.organisationId, scope.projectId, scope.contractId, randomUUID(), member.id, 3, payment])), { code: "42501" })
  assert.equal(await change("include", true), true)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await editor.request.get(paymentPath)).status(), 404)
  assert.deepEqual(await saveContract(pool, scope, { requestId: randomUUID(), base: 4, bankDetails: { version: 3, clause: payment } }),
    { status: "unavailable" })
  assert.equal((await readContract(pool, scope)).revision, 4)
} finally {
  await Promise.all([browser.close(), pool.end(), rm(output, { recursive: true, force: true })])
}
