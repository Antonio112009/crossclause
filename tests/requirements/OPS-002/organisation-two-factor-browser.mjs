// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { listOrganisationMembers, listOrganisations, revokeOrganisationMember, withOrganisationRead } from "../../../src/server/organisations.ts"
import { updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (page, name) => page.getByRole("button", { name, exact: true })
const field = (page, name) => page.getByLabel(name, { exact: true })

async function signIn(page, email, start = origin + "/sign-in") {
  await page.goto(start)
  await field(page, "Email").fill(email)
  await field(page, "Password").fill(password)
  await button(page, "Sign in").click()
}

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  const verifiedOwner = await browser.newPage()
  for (const page of [owner, reader, verifiedOwner]) page.setDefaultTimeout(7500)
  const [existing] = await listOrganisations(pool, actorId)
  assert(existing)
  await signIn(owner, "owner@example.test")
  await owner.waitForURL(origin + "/sign-in/second-factor")
  await owner.getByRole("link", { name: "Set up later", exact: true }).click()
  await owner.waitForURL(origin + "/workspace")
  await owner.getByRole("region", { name: "Protect your account" })
    .getByRole("link", { name: "Set up two-factor authentication", exact: true }).waitFor()
  assert.equal(await owner.getByRole("link", { name: /Browser Fixture Studio/ }).count(), 0)
  assert.equal((await owner.request.get(`${origin}/api/organisations/${existing.id}`)).status(), 403)
  await button(owner, "New organisation").click()
  await field(owner, "Organisation name").fill("Synthetic trial workshop")
  await button(owner, "Create trial organisation").click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const trial = owner.url()
  const organisationId = new URL(trial).pathname.split("/")[2]
  const scope = { organisationId, actorId }
  const api = `${origin}/api/organisations/${organisationId}`
  assert.equal((await owner.request.get(api)).status(), 200)
  await field(owner, "Project name").fill("Synthetic trial project")
  await button(owner, "Create project").click()
  await owner.waitForURL(/\/projects\/[a-f0-9-]+$/)
  const project = owner.url()
  await field(owner, "Contract title").fill("Synthetic trial contract")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const canvas = owner.getByTestId("canvas")
  await canvas.locator(".clause-body p").click()
  const savedText = "The synthetic trial term was saved before enabling the policy."
  await owner.keyboard.insertText(savedText)
  await owner.getByRole("status").filter({ hasText: /^Saved/ }).locator("time.saved-at").waitFor()
  const head = await owner.request.head(contract + "/events")
  assert.equal(head.status(), 204)
  await owner.goto(project + "/people")
  const email = "reader@example.test"
  await registerColleague(owner, reader, { name: "Synthetic Reader", email, role: "reader", password })
  await signIn(reader, email)
  await reader.waitForURL(origin + "/workspace")
  await reader.getByRole("link", { name: /Synthetic trial workshop/ }).waitFor()
  await reader.goto(contract)
  await reader.getByTestId("canvas").getByText(savedText, { exact: true }).waitFor()
  assert.equal((await reader.request.head(contract + "/events")).status(), 204)
  assert.equal((await reader.request.get(trial + "/security")).status(), 404)

  await owner.goto(trial + "/security")
  await owner.getByText("Accounts can sign in to this organisation with a password.", { exact: true }).waitFor()
  assert.equal(await field(owner, "Organisation requirement").count(), 0)
  await enrolFirstSession(verifiedOwner, {
    origin, email: "owner@example.test", password, destination: `${origin}/workspace/${existing.id}`,
  })
  await verifiedOwner.goto(origin + "/workspace")
  assert.equal(await verifiedOwner.getByRole("region", { name: "Protect your account" }).count(), 0)
  assert.equal((await owner.request.get(api)).status(), 403)
  assert.equal((await reader.request.get(api)).status(), 200)
  await verifiedOwner.goto(trial + "/security")
  await verifiedOwner.getByRole("heading", { name: "Security", exact: true }).waitFor()
  const historyRegion = verifiedOwner.getByRole("region", { name: "Two-factor policy history" })
  const policyEvents = historyRegion.getByRole("listitem")
  await historyRegion.getByText("No two-factor policy changes in this part of the history.", { exact: true }).waitFor()
  await field(verifiedOwner, "Organisation requirement").selectOption("on")
  await button(verifiedOwner, "Save requirement").click()
  await verifiedOwner.getByText("Two-factor authentication is required for this organisation.", { exact: true }).waitFor()
  await policyEvents.first().getByText("Password access allowed → Two-factor required", { exact: true }).waitFor()
  assert.equal((await reader.request.get(api)).status(), 403)
  assert.equal((await reader.request.head(contract + "/events")).status(), 403)
  await reader.goto(contract)
  await reader.waitForURL(/\/sign-in\/second-factor/)
  assert.equal(await reader.getByText(savedText, { exact: true }).count(), 0)
  assert.equal((await verifiedOwner.request.get(api)).status(), 200)
  await field(verifiedOwner, "Organisation requirement").selectOption("off")
  await button(verifiedOwner, "Save requirement").click()
  await verifiedOwner.getByText("Accounts can sign in to this organisation with a password.", { exact: true }).waitFor()
  assert.equal((await reader.request.get(api)).status(), 200)
  const history = await withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query(`SELECT version, author_id AS author, previous_required AS previous, required
      FROM crossclause.organisation_two_factor_event WHERE organisation_id = $1 ORDER BY version`, [organisationId])
    return rows
  })
  assert.deepEqual(history, [
    { version: 2, author: actorId, previous: false, required: true },
    { version: 3, author: actorId, previous: true, required: false },
  ])

  await policyEvents.first().getByText("Two-factor required → Password access allowed", { exact: true }).waitFor()
  assert.equal(await policyEvents.count(), 2)
  await policyEvents.nth(1).getByText("Password access allowed → Two-factor required", { exact: true }).waitFor()
  await policyEvents.first().getByText("Browser Owner", { exact: true }).waitFor()
  assert.match(await policyEvents.first().locator("time").getAttribute("datetime"), /^[0-9]{4}-[0-9]{2}-[0-9]{2}T.*Z$/)
  await policyEvents.first().getByText("Event details", { exact: true }).click()
  await policyEvents.first().getByText(actorId, { exact: true }).waitFor()
  assert.deepEqual(await updateOrganisationTwoFactor(pool, scope, 2, false), { required: false, version: 3 })
  await verifiedOwner.reload()
  await policyEvents.nth(1).waitFor()
  assert.equal(await policyEvents.count(), 2)
  assert.equal((await reader.request.get(trial + "/security")).status(), 404)
  assert.equal((await reader.request.get(trial + "/security?beforeTwoFactor=3")).status(), 404)

  await verifiedOwner.goto(`${origin}/workspace/${existing.id}/security`)
  await historyRegion.getByText("No two-factor policy changes in this part of the history.", { exact: true }).waitFor()
  for (let version = 3; version <= 26; version += 1) {
    const required = version % 2 === 1
    assert.deepEqual(await updateOrganisationTwoFactor(pool, scope, version, required), { required, version: version + 1 })
  }
  await verifiedOwner.goto(trial + "/security?beforeIsolation=2")
  await policyEvents.first().getByText(/^Setting version 27 ·/).waitFor()
  assert.equal(await policyEvents.count(), 25)
  await historyRegion.getByRole("link", { name: "Earlier two-factor policy changes", exact: true }).click()
  await historyRegion.getByRole("link", { name: "Latest two-factor policy changes", exact: true }).waitFor()
  await policyEvents.first().getByText(/^Setting version 2 ·/).waitFor()
  assert.equal(await policyEvents.count(), 1)
  assert.equal(new URL(verifiedOwner.url()).searchParams.get("beforeIsolation"), "2")
  await historyRegion.getByRole("link", { name: "Latest two-factor policy changes", exact: true }).click()
  await policyEvents.first().getByText(/^Setting version 27 ·/).waitFor()
  assert.equal(await policyEvents.count(), 25)

  const member = (await listOrganisationMembers(pool, scope)).find(person => person.name === "Synthetic Reader")
  assert(member)
  assert(await revokeOrganisationMember(pool, scope, { accountId: member.id, version: member.version, requestId: randomUUID() }))
  await reader.context().clearCookies()
  await signIn(reader, email)
  await reader.waitForURL(origin + "/workspace")
  await reader.getByRole("heading", { name: "No organisations available", exact: true }).waitFor()
  await reader.getByRole("region", { name: "Protect your account" }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
