// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readContract } from "../../../src/server/contracts.ts"
import { changeOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const scopeQuestion = "What have the parties agreed to deliver?"
const evidenceQuestion = "How will the parties show the work is complete?"
const deadlineQuestion = "What should happen if a deadline is missed?"
const answer = "The supplier listed the synthetic maintenance tasks in a private proposal."
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name", { exact: true }).fill("General questions fixture")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "General questions fixture", exact: true }).waitFor()
  const project = owner.url()
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic untemplated contract")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const questions = owner.locator(".drafting-questions")
  const primary = questions.locator(":scope > .drafting-question")
  const guidance = questions.getByLabel("Guidance level", { exact: true })
  await primary.getByText(scopeQuestion, { exact: true }).waitFor()
  await guidance.selectOption("Thorough")
  await questions.getByText(deadlineQuestion, { exact: true }).waitFor()
  await guidance.selectOption("Essential")
  assert.equal(await questions.getByText(deadlineQuestion, { exact: true }).count(), 0)
  await guidance.selectOption("Silent")
  await primary.getByText(scopeQuestion, { exact: true }).waitFor({ state: "hidden" })
  await button(questions, "Show open questions").click()
  await primary.getByText(scopeQuestion, { exact: true }).waitFor()
  await guidance.selectOption("Balanced")

  await primary.getByText("Record a decision", { exact: true }).click()
  await primary.getByLabel("Answer or reason", { exact: true }).fill(answer)
  await button(primary, "Save answer").click()
  await primary.getByText(evidenceQuestion, { exact: true }).waitFor()
  await owner.reload()
  await questions.getByText("Saved decisions (1)", { exact: true }).click()
  await questions.locator(".clause-note-body").getByText(answer, { exact: true }).waitFor()
  assert.equal(await owner.getByTestId("canvas").getByText(answer, { exact: true }).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 1)

  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const contents = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(!contents.includes(answer) && !contents.includes(evidenceQuestion))

  assert.equal(await changeOrganisationIsolation(pool, scope, 1, false), "saved")
  await owner.goto(origin + "/workspace")
  await owner.getByRole("link", { name: "2 open drafting questions", exact: true }).click()
  await owner.getByRole("link", { name: "Synthetic untemplated contract", exact: true }).waitFor()
  await owner.getByText(deadlineQuestion, { exact: true }).waitFor()
  assert.equal(await owner.getByText(answer, { exact: true }).count(), 0)
  assert.equal(await owner.getByText(scopeQuestion, { exact: true }).count(), 0)

  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic question reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  await reader.getByRole("heading", { name: "Synthetic untemplated contract", exact: true, level: 1 }).waitFor()
  assert.equal(await reader.locator(".drafting-questions").count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
