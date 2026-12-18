// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { changeContractDraftingBrief, createContractFromProjectTemplate } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createProjectTemplate, setProjectTemplateAvailability } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: new URL(owner.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Required inputs project"))
  const project = owner.url() + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const colleague = { email: "reviewer@example.test", name: "Synthetic Reviewer", role: "reviewer", password }
  await registerColleague(owner, reviewer, colleague)
  await enrolFirstSession(reviewer, { origin, ...colleague })

  const template = await createProjectTemplate(pool, scope, randomUUID(), {
    name: "Supply outline", purpose: "", headings: ["Payment"],
    requiredFields: ["paymentBasis", "paymentCurrency", "commercialDates"],
  })
  assert(template)
  assert(await createContractFromProjectTemplate(pool, scope, "Supply trial draft", template, null))
  const privateValue = "Internal currencies are GBP and a fictional unit of account"
  const first = await changeContractDraftingBrief(pool, scope, { base: 1, requestId: randomUUID(),
    brief: { paymentCurrency: privateValue, notApplicable: ["commercialDates"] } })
  assert.equal(first.status, "saved")
  const old = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: first.revision, name: "Before pricing" })
  assert(old)
  const next = await changeContractDraftingBrief(pool, scope, { base: first.revision, requestId: randomUUID(),
    brief: { paymentBasis: "Private pricing rate", commercialDates: "Private delivery trigger" } })
  assert.equal(next.status, "saved")
  const latest = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: next.revision, name: "Pricing recorded" })
  assert(latest)
  assert.equal(await setProjectTemplateAvailability(pool, scope, template, { base: 0, requestId: randomUUID(), withdrawn: true }), "saved")

  const contract = project + "/contracts/" + scope.contractId
  const report = (snapshot, download = "") => contract + "/checks" + download + "?snapshot=" + snapshot.id
  const coverage = owner.getByRole("region", { name: "Coverage", exact: true })
  const field = label => coverage.locator("dt").filter({ hasText: new RegExp("^" + label + "$") }).locator("..")
  await owner.goto(report(old))
  await coverage.getByRole("heading", { name: "Required drafting inputs" }).waitFor()
  await coverage.getByText("Supply outline · Version 1", { exact: true }).waitFor()
  await field("Payment amounts or basis").getByText("Open", { exact: true }).waitFor()
  await field("Currency").getByText("Recorded", { exact: true }).waitFor()
  await field("Key commercial dates or triggers").getByText("Not applicable", { exact: true }).waitFor()
  assert.equal(await coverage.getByText("Our party", { exact: true }).count(), 0)
  assert(!(await coverage.textContent()).includes(privateValue))

  const oldMarkdown = await owner.request.get(report(old, "/report"))
  assert.equal(oldMarkdown.status(), 200)
  const oldText = await oldMarkdown.text()
  for (const heading of ["Payment amounts or basis · Open", "Currency · Recorded", "Key commercial dates or triggers · Not applicable"]) {
    assert(oldText.includes(heading), heading)
  }
  assert(!oldText.includes(privateValue))
  await owner.goto(report(latest))
  await field("Payment amounts or basis").getByText("Recorded", { exact: true }).waitFor()
  await field("Currency").getByText("Open", { exact: true }).waitFor()
  await field("Key commercial dates or triggers").getByText("Recorded", { exact: true }).waitFor()

  await reviewer.goto(report(old))
  await reviewer.getByRole("heading", { name: "Integrity check", exact: true }).waitFor()
  assert.equal(await reviewer.getByRole("heading", { name: "Required drafting inputs" }).count(), 0)
  assert.equal(await reviewer.getByRole("link", { name: "Download Markdown report", exact: true }).count(), 0)
  const reviewMarkdown = await reviewer.request.get(report(old, "/report"))
  assert.equal(reviewMarkdown.status(), 404)
  assert.deepEqual(await reviewMarkdown.json(), { error: "not_found" })

  const noFields = await createProjectTemplate(pool, scope, randomUUID(), { name: "Simple outline", purpose: "", headings: ["Simple heading"] })
  assert(noFields)
  const simple = { ...scope, contractId: randomUUID() }
  assert(await createContractFromProjectTemplate(pool, simple, "Simple trial draft", noFields, null))
  const unconfigured = await nameContractSnapshot(pool, simple, { id: randomUUID(), revision: 1, name: "Unconfigured" })
  assert(unconfigured)
  await owner.goto(project + "/contracts/" + simple.contractId + "/checks?snapshot=" + unconfigured.id)
  await coverage.getByText("This template version has no required drafting inputs.", { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
