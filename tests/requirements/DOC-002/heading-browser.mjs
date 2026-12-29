// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { targetTitle } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openPanelTab } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const [, , organisationId] = new URL(organisation).pathname.split("/")
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Stable headings project"))
  assert(await createContract(pool, scope, "Synthetic SOW with stable headings", { id: "sow", version: 1 }))
  const initial = await readContract(pool, scope)
  const draft = structuredClone(initial.draft)
  const target = draft.order.find(id => targetTitle(id, draft.clauses) === "Acceptance")
  assert(target)
  const source = draft.order[0]
  draft.clauses[source].content[0].content = [
    { type: "text", text: "See the inspection process in " }, { type: "reference", attrs: { target } },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert(await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Original headings" }))
  const contract = organisation + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await owner.goto(contract + "?clause=" + target)

  const canvas = owner.getByTestId("canvas")
  const outline = owner.getByRole("navigation", { name: "Document outline", exact: true })
  const inspector = owner.getByRole("complementary", { name: "Reference inspector", exact: true })
  const section = canvas.locator('[data-clause="' + target + '"]')
  const heading = name => section.getByRole("heading", { name: new RegExp(name + "$") })
  const saved = () => owner.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  const prompt = "What evidence will confirm acceptance?"
  await openPanelTab(owner, "Questions")
  await inspector.getByText(prompt, { exact: true }).waitFor()
  await button(outline, "Rename selected clause").click()
  await outline.getByLabel("Clause title", { exact: true }).fill("Inspection criteria")
  await button(outline, "Save title").click()
  await heading("Inspection criteria").waitFor()
  assert.equal(await outline.getByRole("button", { name: /Inspection criteria$/ }).getAttribute("aria-current"), "location")
  await inspector.getByText(prompt, { exact: true }).waitFor()
  await button(inspector, "Go to Inspection criteria").waitFor()
  await saved()

  await button(owner, "Undo").click()
  await heading("Acceptance").waitFor()
  await saved()
  await button(owner, "Redo").click()
  await heading("Inspection criteria").waitFor()
  await saved()

  await owner.reload()
  await heading("Inspection criteria").waitFor()
  const ref = button(canvas, "Clause " + (draft.order.indexOf(target) + 1))
  assert.equal(await ref.getAttribute("data-reference"), target)
  await ref.click()
  await inspector.getByRole("heading", { name: "Inspection criteria", exact: true }).waitFor()
  const current = await readContract(pool, scope)
  assert.deepEqual(current.draft.order, draft.order)
  assert.deepEqual(current.draft.clauses[target].content, draft.clauses[target].content)
  assert.equal(current.draft.clauses[target].attrs.originalTitle, "Acceptance")
  await owner.goto(contract + "?revision=2&clause=" + target)
  await heading("Acceptance").waitFor()
  assert.equal(await button(outline, "Rename selected clause").count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
