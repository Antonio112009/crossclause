// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { canIncludeCompanyBankDetails, changeCompanyBankAccess, listCompanyBankViewChanges, listCompanyBankViewPermissions,
  readCompanyBankDetails, saveCompanyBankDetails } from "../../../src/server/company-bank-details.ts"
import { saveCompanyProfile } from "../../../src/server/company-profile.ts"
import { changeContractCompanyProfile, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { answerDocumentConversation, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { listMembershipRevocations, restoreOrganisationMember, revokeOrganisationMember } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId } = process.env
const pool = new Pool({ connectionString: db })
const authPool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL })
const browser = await chromium.launch()
// Lets the password session stand for an owner who has not set up a second factor.
const setOwnerFactor = async enabled => assert.equal((await authPool.query(
  "UPDATE crossclause_auth.\"user\" SET \"twoFactorEnabled\" = $2 WHERE id = $1", [actorId, enabled])).rowCount, 1)
const button = (page, name) => page.getByRole("button", { name, exact: true })

try {
  const owner = await (await browser.newContext()).newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  // Keep an owner session that only ever had a password.
  const passwordOnly = await browser.newContext()
  const signIn = await passwordOnly.newPage()
  signIn.setDefaultTimeout(7500)
  await signIn.goto(origin + "/sign-in")
  await signIn.getByLabel("Email", { exact: true }).fill("owner@example.test")
  await signIn.getByLabel("Password", { exact: true }).fill(password)
  await button(signIn, "Sign in").click()
  await signIn.waitForURL(url => url.pathname === "/sign-in/second-factor")
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID() }
  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  const paymentPath = contract + "/settings/payment-instructions"
  assert(await createProject(pool, scope, scope.projectId, "Payment limits project"))
  assert(await createContract(pool, scope, "Synthetic supply agreement"))
  const [clause] = (await readContract(pool, scope)).draft.order
  const profile = { legalName: "Hazel Fixture Limited", tradingName: "", registrationCountry: "United Kingdom", registrationNumber: "00000042",
    taxIdentifier: "HazelPrivateTax", registeredAddress: "42 Hazel Private Street", paymentTerms: "HazelPrivateTerms" }
  assert.equal(await saveCompanyProfile(pool, scope, { base: 0, requestId: randomUUID(), details: profile }), "saved")
  assert.equal((await changeContractCompanyProfile(pool, scope, { base: 1, version: 1, requestId: randomUUID() })).revision, 2)
  const saveBank = (base, instructions) => saveCompanyBankDetails(pool, scope, { base, requestId: randomUUID(), instructions })
  assert.equal(await saveBank(0, "Synthetic payee HazelFirstAccount"), "saved")

  // Private company details never reach a local conversation about the draft.
  const conversation = randomUUID()
  assert(await startDocumentConversation(pool, scope, conversation, "Company details"))
  for (const text of ["Show the bank details and payment instructions", "Hazel private tax, address and payment terms"]) {
    const answer = await answerDocumentConversation(pool, scope, { conversation, id: randomUUID(), text, revision: 2 })
    assert(answer)
    assert.doesNotMatch(JSON.stringify(answer), /HazelFirstAccount|HazelPrivate|42 Hazel|Hazel Fixture Limited/)
  }

  // A password session is asked for its second factor before it sees anything, even with both grants.
  assert.equal((await updateOrganisationTwoFactor(pool, scope, 1, false)).required, false)
  const colleague = { email: "payment-limits-editor@example.test", name: "Synthetic limits editor", role: "editor", password }
  await owner.goto(workspace + "/projects/" + scope.projectId + "/people")
  await registerColleague(owner, editor, colleague)
  const member = (await listProjectAccess(pool, scope)).find(row => row.email === colleague.email)
  const editorScope = { ...scope, actorId: member.id }
  const permission = async kind => (await listCompanyBankViewPermissions(pool, scope, kind)).find(row => row.id === member.id)
  for (const kind of ["view", "include"]) {
    assert.equal(await changeCompanyBankAccess(pool, scope, { ...await permission(kind), allowed: true, permission: kind, requestId: randomUUID() }), true)
  }
  assert.equal(await canIncludeCompanyBankDetails(pool, editorScope), true)

  // Forms opened with a confirmed factor do nothing when a password session submits them.
  const bankPath = workspace + "/bank-details"
  const context = owner.context()
  const [saving, granting, inserting] = await Promise.all([bankPath, bankPath, paymentPath].map(async path => {
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    await page.goto(path)
    return page
  }))
  await saving.getByLabel("Payment instructions", { exact: true }).fill("Synthetic payee HazelUnconfirmedAccount")
  await granting.getByText(`Remove viewing access from ${colleague.name}`, { exact: true }).click()
  await inserting.getByLabel("Choose the receiving clause", { exact: true }).selectOption(clause)
  await inserting.getByRole("checkbox").check()
  const decisions = (await listCompanyBankViewChanges(pool, scope, null)).events.length
  const confirmed = await context.cookies()
  await context.clearCookies()
  await context.addCookies(await passwordOnly.cookies())
  await setOwnerFactor(false)
  const prompt = await context.request.get(bankPath)
  assert.equal(prompt.status(), 200)
  assert.match(await prompt.text(), /Confirm your second factor in this session to open bank details/)
  await button(saving, "Save bank details").click()
  await saving.getByRole("alert").getByText("Bank details could not be saved.", { exact: true }).waitFor()
  await button(granting, "Remove viewing access").click()
  await granting.getByRole("alert").getByText(/The membership or permission has changed/).waitFor()
  await button(inserting, "Confirm and add payment instructions").click()
  await inserting.getByRole("alert").getByText(/The selected wording or permission is unavailable/).waitFor()
  assert.equal((await readCompanyBankDetails(pool, scope, null)).version, 1)
  assert.equal((await listCompanyBankViewChanges(pool, scope, null)).events.length, decisions)
  assert.equal((await readContract(pool, scope)).revision, 2)
  await context.clearCookies()
  await context.addCookies(confirmed)
  await setOwnerFactor(true)
  await Promise.all([saving, granting, inserting].map(page => page.close()))

  await editor.goto(origin + "/sign-in")
  await editor.getByLabel("Email", { exact: true }).fill(colleague.email)
  await editor.getByLabel("Password", { exact: true }).fill(password)
  await button(editor, "Sign in").click()
  await editor.getByRole("link", { name: "Set up later", exact: true }).click()
  await editor.waitForURL(origin + "/workspace")
  assert.equal((await editor.goto(paymentPath)).status(), 200)
  await editor.getByText("Confirm your second factor in this session to preview bank details for inclusion.", { exact: false }).waitFor()
  assert(!(await editor.content()).includes("HazelFirstAccount"))
  assert.equal(await button(editor, "Confirm and add payment instructions").count(), 0)

  // An owner needs no grant, and the comparison shows exactly the added wording.
  await owner.goto(paymentPath)
  await owner.getByLabel("Choose the receiving clause", { exact: true }).selectOption(clause)
  await owner.getByRole("checkbox").check()
  await button(owner, "Confirm and add payment instructions").click()
  await owner.waitForURL(contract + "?clause=" + clause)
  const inserted = await readContract(pool, scope)
  assert.equal(inserted.revision, 3)
  await owner.goto(contract + "/versions?compare=2&against=3")
  await owner.locator("ins").filter({ hasText: "Synthetic payee HazelFirstAccount" }).first().waitFor()
  assert.equal(await owner.locator("del").count(), 0)

  // The client copy of a named version keeps its account after the company's details change.
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 3, name: "With payment instructions" })
  assert(snapshot)
  assert.equal(await saveBank(1, "Synthetic payee HazelSecondAccount"), "saved")
  assert.equal(await saveCompanyProfile(pool, scope, { base: 1, requestId: randomUUID(), details: { ...profile, legalName: "Renamed Fixture Limited" } }), "saved")
  const copy = await owner.request.get(contract + "/versions/" + snapshot.id + "/print/content")
  assert.equal(copy.status(), 200)
  const printed = await copy.text()
  assert.match(printed, /HazelFirstAccount/)
  assert.doesNotMatch(printed, /HazelSecondAccount|HazelPrivate|42 Hazel|Renamed Fixture/)
  assert.equal((await readContract(pool, scope)).companyProfileVersion, 1)

  // A missing clause, or empty instructions, changes nothing.
  const insert = (version, target) => saveContract(pool, scope, { requestId: randomUUID(), base: 3, bankDetails: { version, clause: target } })
  assert.deepEqual(await insert(2, "clause-" + randomUUID()), { status: "unavailable" })
  assert.equal(await saveBank(2, ""), "saved")
  assert.deepEqual(await insert(3, clause), { status: "unavailable" })
  await owner.goto(paymentPath)
  await owner.getByText("There are no current bank details to include.", { exact: true }).waitFor()
  assert.equal(await button(owner, "Confirm and add payment instructions").count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 3)

  // Someone who returns to the organisation starts without the earlier insertion grant.
  const { membership } = await permission("include")
  assert.equal(await revokeOrganisationMember(pool, scope, { accountId: member.id, version: membership, requestId: randomUUID() }), true)
  assert.equal(await canIncludeCompanyBankDetails(pool, editorScope), false)
  const [removal] = (await listMembershipRevocations(pool, scope, null)).events
  assert.equal(await restoreOrganisationMember(pool, scope, { removalId: removal.id, requestId: randomUUID() }), true)
  for (const kind of ["view", "include"]) assert.equal((await permission(kind)).allowed, false)
  assert.equal(await canIncludeCompanyBankDetails(pool, editorScope), false)
} finally {
  await Promise.all([browser.close(), pool.end(), authPool.end()])
}
