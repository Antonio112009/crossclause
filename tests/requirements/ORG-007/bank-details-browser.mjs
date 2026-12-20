// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { canReadCompanyBankDetails, changeCompanyBankView, listCompanyBankViewChanges, listCompanyBankViewPermissions,
  readCompanyBankDetails, saveCompanyBankDetails } from "../../../src/server/company-bank-details.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { createOrganisation, listMembershipRevocations, restoreOrganisationMember, revokeOrganisationMember,
  withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { searchWorkspace } from "../../../src/server/workspace-search.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId } = process.env
const pool = new Pool({ connectionString: db })
const browser = await chromium.launch()
const field = (page, name) => page.getByLabel(name, { exact: true })
const button = (page, name) => page.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage()
  const colleague = await browser.newPage()
  for (const page of [owner, colleague]) page.setDefaultTimeout(7500)

  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId }
  const bank = workspace + "/bank-details"
  const unrelated = { ...scope, organisationId: randomUUID() }
  assert(await createOrganisation(pool, unrelated, "Separate company without payment instructions"))
  assert.equal(await readCompanyBankDetails(pool, unrelated, null), null)
  const projectScope = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, projectScope, projectScope.projectId, "Shared invoice drafting project"))
  assert(await createContract(pool, projectScope, "Private bank recursion fixture agreement"))
  const project = workspace + "/projects/" + projectScope.projectId
  assert.deepEqual(await updateOrganisationTwoFactor(pool, scope, 1, false), { required: false, version: 2 })

  const member = { email: "bank-details-colleague@example.test", name: "Synthetic payment colleague", role: "reader", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, colleague, member)
  const memberId = (await listProjectAccess(pool, projectScope)).find(account => account.email === member.email).id
  const viewer = { ...scope, actorId: memberId }
  assert.equal(await canReadCompanyBankDetails(pool, viewer), false)

  await owner.goto(workspace + "/profile")
  await owner.getByRole("link", { name: "Bank details", exact: true }).click()
  const original = "Synthetic account reference CedarBankExample\nAccount ending 0001"
  const paymentField = field(owner, "Payment instructions")
  await paymentField.fill(original)
  await button(owner, "Save bank details").click()
  await owner.getByRole("status").filter({ hasText: /Version 1/ }).waitFor()
  assert.equal((await readCompanyBankDetails(pool, scope, null)).instructions, original)

  const replacement = "Synthetic account reference CedarBankCurrent\nAccount ending 0002"
  const requestId = randomUUID()
  const input = { base: 1, requestId, instructions: replacement.replace("\n", "\r\n") }
  assert.equal(await saveCompanyBankDetails(pool, scope, input), "saved")
  assert.equal(await saveCompanyBankDetails(pool, scope, input), "saved")
  assert.equal(await saveCompanyBankDetails(pool, scope, { ...input, instructions: "Different detail" }), "stale")
  assert.equal(await saveCompanyBankDetails(pool, scope, { base: 1, requestId: randomUUID(), instructions: "Stale edit" }), "stale")
  assert.equal(await saveCompanyBankDetails(pool, scope, { base: 2, requestId: randomUUID(), instructions: "Unsafe\u0000entry" }), "invalid")
  assert.equal(await saveCompanyBankDetails(pool, viewer, { base: 2, requestId: randomUUID(), instructions: "Denied edit" }), "unavailable")
  assert.equal(await readCompanyBankDetails(pool, unrelated, null), null)
  await owner.reload()
  await owner.getByRole("status").filter({ hasText: /Version 2/ }).waitFor()
  assert.equal(await paymentField.inputValue(), replacement)
  await owner.getByRole("link", { name: "Previous bank details version", exact: true }).click()
  await owner.getByText("CedarBankExample", { exact: false }).waitFor()
  await owner.getByRole("link", { name: "Current bank details", exact: true }).click()

  const initial = (await listCompanyBankViewPermissions(pool, scope)).find(permission => permission.id === memberId)
  assert.equal(initial.allowed, false)
  const denied = { ...initial, id: memberId, allowed: true, requestId: randomUUID() }
  assert.equal(await changeCompanyBankView(pool, viewer, denied), false)
  assert.equal(await changeCompanyBankView(pool, unrelated, denied), false)
  await owner.getByText(`Grant viewing access to ${member.name}`, { exact: true }).click()
  await button(owner, "Grant viewing access").click()
  await owner.getByText("Can view current details", { exact: true }).waitFor()
  assert.equal((await listCompanyBankViewChanges(pool, scope, null)).events.length, 1)

  await colleague.goto(origin + "/sign-in")
  await field(colleague, "Email").fill(member.email)
  await field(colleague, "Password").fill(password)
  await button(colleague, "Sign in").click()
  await colleague.getByRole("link", { name: "Set up later", exact: true }).click()
  await colleague.waitForURL(origin + "/workspace")
  assert.equal((await colleague.goto(bank)).status(), 200)
  await colleague.getByRole("link", { name: "Set up or verify your second factor", exact: true }).waitFor()
  await colleague.getByText(/^Confirm your second factor in this session to open bank details\./).waitFor()
  assert.equal(await colleague.getByText("CedarBankCurrent", { exact: false }).count(), 0)
  await button(colleague, "Sign out").click()
  await colleague.waitForURL(origin + "/sign-in")
  await enrolFirstSession(colleague, { origin, ...member })
  await colleague.goto(workspace)
  await colleague.getByRole("link", { name: "Bank details", exact: true }).click()
  await colleague.getByText("CedarBankCurrent", { exact: false }).waitFor()
  assert.equal(await button(colleague, "Save bank details").count(), 0)
  assert.equal((await colleague.request.get(bank + "?version=1")).status(), 404)
  assert.equal((await colleague.request.get(workspace + "/profile")).status(), 404)
  assert.equal((await readCompanyBankDetails(pool, viewer, null)).instructions, replacement)
  assert.equal(await readCompanyBankDetails(pool, viewer, 1), null)
  const rawDetails = await withOrganisationRead(pool, viewer, client =>
    client.query("SELECT FROM crossclause.company_bank_details_version"))
  assert.equal(rawDetails.rowCount, 0)
  const outside = await withOrganisationRead(pool, { ...unrelated, actorId: memberId }, client =>
    client.query("SELECT FROM crossclause.read_current_company_bank_details($1)", [scope.organisationId]))
  assert.equal(outside.rowCount, 0)
  assert.deepEqual(await listCompanyBankViewChanges(pool, viewer, null), { events: [], earlier: null })
  assert(!(await (await colleague.request.get(project + "/contracts/" + projectScope.contractId)).text()).includes("CedarBankCurrent"))
  assert.deepEqual(await searchWorkspace(pool, scope, null, { text: "CedarBankCurrent", phrase: true }), [])
  await colleague.getByRole("link", { name: "Browser Fixture Studio", exact: true }).click()
  await colleague.waitForURL(workspace)

  await owner.getByText(`Remove viewing access from ${member.name}`, { exact: true }).click()
  await button(owner, "Remove viewing access").click()
  await owner.getByText("No viewing access", { exact: true }).waitFor()
  assert.equal((await colleague.request.get(bank)).status(), 404)
  const reopened = colleague.waitForResponse(response => response.url() === bank && response.request().isNavigationRequest())
  await colleague.evaluate(() => history.back())
  assert.equal((await reopened).status(), 404)
  assert.equal(await readCompanyBankDetails(pool, viewer, null), null)
  assert.equal((await colleague.request.get(project)).status(), 200)
  const [revoked, granted] = (await listCompanyBankViewChanges(pool, scope, null)).events
  assert.deepEqual([revoked.allowed, granted.allowed, revoked.recipient, revoked.actor], [false, true, member.name, "Browser Owner"])
  assert.equal(await changeCompanyBankView(pool, scope, { ...initial, allowed: true, requestId: granted.requestId }), true)
  assert.equal(await changeCompanyBankView(pool, scope, { ...initial, allowed: true, requestId: randomUUID() }), false)
  assert.equal((await listCompanyBankViewChanges(pool, scope, null)).events.length, 2)
  await assert.rejects(withOrganisationWrite(pool, scope, client =>
    client.query("UPDATE crossclause.company_bank_view_change SET allowed = true")), { code: "42501" })

  const fresh = (await listCompanyBankViewPermissions(pool, scope)).find(permission => permission.id === memberId)
  assert.equal(await changeCompanyBankView(pool, scope, { ...fresh, allowed: true, requestId: randomUUID() }), true)
  assert.equal(await canReadCompanyBankDetails(pool, viewer), true)
  assert.equal(await revokeOrganisationMember(pool, scope, { accountId: memberId, version: fresh.membership, requestId: randomUUID() }), true)
  const [removal] = (await listMembershipRevocations(pool, scope, null)).events
  assert.equal(await restoreOrganisationMember(pool, scope, { removalId: removal.id, requestId: randomUUID() }), true)
  assert.equal(await canReadCompanyBankDetails(pool, viewer), false)
  assert.equal((await colleague.request.get(bank)).status(), 404)

  await owner.reload()
  await paymentField.fill("")
  await button(owner, "Save bank details").click()
  await owner.getByRole("status").filter({ hasText: /Version 3/ }).waitFor()
  assert.equal((await readCompanyBankDetails(pool, scope, null)).instructions, "")
  assert.equal((await readCompanyBankDetails(pool, scope, 1)).instructions, original)
  await owner.goto(workspace + "/profile")
  assert(!(await owner.locator("body").textContent()).includes("CedarBank"))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
