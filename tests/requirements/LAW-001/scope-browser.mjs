// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const owner = await browser.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Legal scope fixture")
  await owner.getByRole("button", { name: "Create project", exact: true }).click()
  await owner.getByRole("heading", { name: "Legal scope fixture", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")

  const cases = [
    { law: { code: "SC", customName: null }, label: "Scotland",
      prompt: "Confirm the intended execution date and assessment date for legal review." },
    { law: null, label: "To be selected",
      prompt: "Choose the governing law and confirm the intended execution date and assessment date for legal review." },
  ]
  for (const { law, label, prompt } of cases) {
    const contractId = randomUUID()
    const scope = { organisationId, projectId, contractId, actorId }
    assert(await createContract(pool, scope, "Synthetic law scope draft", undefined, law))
    const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Scope check" })
    assert(snapshot)
    const endpoint = project + "/contracts/" + contractId + "/checks"
    await owner.goto(endpoint + "?snapshot=" + snapshot.id)
    const review = owner.getByRole("region", { name: "Review scope", exact: true })
    await review.getByText("Governing law · " + label, { exact: true }).waitFor()
    await review.getByText("Contract structure · Legal pack unavailable", { exact: true }).waitFor()
    await review.getByText(prompt, { exact: true }).waitFor()
    await owner.getByRole("region", { name: "Coverage", exact: true }).getByText(/1 clause checked/).waitFor()

    const response = await owner.request.get(endpoint + "/report?snapshot=" + snapshot.id)
    assert.equal(response.status(), 200)
    const report = await response.text()
    assert(report.includes("- Governing law: " + label))
    assert(report.includes("- Review scope: Contract structure"))
    assert(report.includes("- Legal pack: Unavailable"))
    assert(report.includes(prompt))
    assert(!report.includes("England and Wales"))
  }
} finally {
  await Promise.all([browser.close(), pool.end()])
}
