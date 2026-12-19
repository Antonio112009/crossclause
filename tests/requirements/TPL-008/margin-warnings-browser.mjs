// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { changeContractLetterhead, createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (target, name) => target.getByRole("button", { name, exact: true })
const headerWarning = (target) => target.getByText(/^The running header may wrap or be clipped\./)
const footerWarning = (target) => target.getByText(/^The footer may wrap or be clipped next to the page count\./)

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin: process.env.CROSSCLAUSE_URL, email: "owner@example.test",
    password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }

  await owner.getByRole("link", { name: "Letterheads", exact: true }).click()
  const name = "Synthetic narrow margin layout"
  const header = owner.getByLabel("Header from page 2", { exact: true })
  const footer = owner.getByLabel("Footer line", { exact: true })
  const margin = owner.getByLabel("Margins (mm)", { exact: true })
  const size = owner.getByLabel("Paper size", { exact: true })
  const sample = owner.getByRole("region", { name: "Live sample", exact: true })
  const longLine = "W".repeat(64)

  await owner.getByLabel("Letterhead name", { exact: true }).fill(name)
  await owner.getByLabel("Typeface", { exact: true }).selectOption("sans")
  await margin.fill("35")
  await header.fill(longLine)
  await footer.fill(longLine)
  await headerWarning(sample).waitFor()
  await footerWarning(sample).waitFor()
  await margin.fill("15")
  await headerWarning(sample).waitFor({ state: "hidden" })
  await footerWarning(sample).waitFor()
  await size.selectOption("letter")
  await footerWarning(sample).waitFor()
  await size.selectOption("a4")
  await margin.fill("35")
  await headerWarning(sample).waitFor()
  await button(owner, "Create letterhead").click()
  await owner.getByText(name + " · Version 1", { exact: true }).waitFor()
  const id = new URL(owner.url()).searchParams.get("letterhead")
  assert(id)

  await header.fill("Example Studio")
  await footer.fill("Example Studio")
  await owner.getByLabel("Typeface", { exact: true }).selectOption("serif")
  await footerWarning(sample).waitFor({ state: "hidden" })
  await headerWarning(sample).waitFor({ state: "hidden" })
  await button(owner, "Undo last change").click()
  await button(owner, "Undo last change").click()
  await footerWarning(sample).waitFor()
  await button(owner, "Reset").click()
  await headerWarning(sample).waitFor()
  await footerWarning(sample).waitFor()
  assert(await button(owner, "Save new version").isDisabled())

  await header.fill("Example Studio")
  await footer.fill("Example Studio")
  await button(owner, "Save new version").click()
  await owner.getByText(name + " · Version 2", { exact: true }).waitFor()
  await headerWarning(sample).waitFor({ state: "hidden" })
  await footerWarning(sample).waitFor({ state: "hidden" })

  assert(await createProject(pool, scope, scope.projectId, "Margin warning project"))
  assert(await createContract(pool, scope, "Synthetic margin warning agreement"))
  const original = await changeContractLetterhead(pool, scope, { base: 1, requestId: randomUUID(), selection: { id, version: 1 } })
  assert.equal(original.status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: original.revision, name: "Narrow margin layout" })
  assert(snapshot)
  const agreement = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId

  await owner.goto(agreement + "/settings")
  await owner.getByLabel("Letterhead", { exact: true }).selectOption(id + ":2")
  await button(owner, "Preview layout").click()
  const saved = owner.getByRole("region", { name: "Saved layout", exact: true })
  const proposed = owner.getByRole("region", { name: "Selected layout", exact: true })
  await headerWarning(saved).waitFor()
  await footerWarning(saved).waitFor()
  await proposed.getByRole("heading", { name: "Selected layout" }).waitFor()
  assert.equal(await footerWarning(proposed).count(), 0)
  assert.equal(await headerWarning(proposed).count(), 0)

  await owner.goto(agreement)
  await button(owner, "Preview saved contract").click()
  const preview = owner.getByRole("dialog", { name: "Client preview", exact: true })
  await headerWarning(preview).waitFor()
  await footerWarning(preview).waitFor()
  await preview.getByText(/^Word uses Arial\./).waitFor()

  const pin = await changeContractLetterhead(pool, scope, { base: original.revision, requestId: randomUUID(), selection: { id, version: 2 } })
  assert.equal(pin.status, "saved")
  const href = agreement + "/versions/" + snapshot.id + "/print"
  await owner.goto(href)
  await headerWarning(owner).waitFor()
  await footerWarning(owner).waitFor()
  await owner.getByText(/^Word uses Arial\./).waitFor()
  assert.equal((await owner.request.get(href + "/word")).status(), 200)
  const client = await owner.request.get(href + "/content")
  assert.equal(client.status(), 200)
  const html = await client.text()
  assert(html.includes(longLine))
  assert(!html.includes("may wrap or be clipped"))
} finally {
  await Promise.all([browser.close(), pool.end()])
}
