// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const pane = page => page.locator("details.drafting-questions")
const scopePrompt = "What is outside scope?"
const acceptancePrompt = "What evidence will confirm acceptance?"

const browser = await chromium.launch()
try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Drafting decisions project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Drafting decisions project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await owner.goto(project)
  await owner.getByRole("link", { name: "Browse starter templates", exact: true }).click()
  await owner.getByRole("link", { name: "Statement of Work (SOW)", exact: true }).click()
  const preview = owner.getByRole("region", { name: "Statement of Work (SOW)", exact: true })
  await preview.getByLabel("Contract title", { exact: true }).fill("Synthetic SOW with decisions")
  await button(preview, "Create from this template").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const questions = pane(owner)
  const primary = questions.locator(":scope > .drafting-question")
  await primary.getByText(scopePrompt, { exact: true }).waitFor()
  await primary.getByText("Record a decision", { exact: true }).click()
  await button(primary, "Save answer").click()
  await primary.getByRole("alert").getByText("Enter an answer or reason for this decision.", { exact: true }).waitFor()
  const answer = "Synthetic private answer about training."
  await primary.getByLabel("Answer or reason", { exact: true }).fill(answer)
  await button(primary, "Save answer").click()
  await primary.getByText(acceptancePrompt, { exact: true }).waitFor()
  await primary.getByText("Record a decision", { exact: true }).click()
  await button(primary, "Defer").click()
  await questions.getByText("Saved decisions (2)", { exact: true }).waitFor()
  await owner.reload()
  await questions.getByText("Saved decisions (2)", { exact: true }).click()
  const original = questions.getByRole("listitem").filter({ hasText: scopePrompt })
  const deferred = questions.getByRole("listitem").filter({ hasText: acceptancePrompt })
  await original.getByText("Answered", { exact: true }).waitFor()
  await original.getByRole("paragraph").getByText(answer, { exact: true }).waitFor()
  await deferred.getByText("Deferred", { exact: true }).waitFor()
  assert.equal(await deferred.getByRole("link", { name: "Open recorded revision 1", exact: true }).count(), 1)

  await deferred.getByText("Update decision", { exact: true }).click()
  await button(deferred, "Reopen question").click()
  await primary.getByText(acceptancePrompt, { exact: true }).waitFor()
  await primary.getByText("Reopened", { exact: true }).waitFor()
  await primary.getByText("Record a decision", { exact: true }).click()
  await primary.getByLabel("Answer or reason", { exact: true }).fill("Acceptance is covered in the main agreement.")
  await button(primary, "Mark inapplicable").click()
  await questions.getByText("Saved decisions (2)", { exact: true }).waitFor()
  if (!(await deferred.getByText("Inapplicable", { exact: true }).isVisible())) {
    await questions.getByText("Saved decisions (2)", { exact: true }).click()
  }
  await deferred.getByText("Inapplicable", { exact: true }).waitFor()

  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const xml = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(!xml.includes(answer) && !xml.includes("covered in the main agreement"))
  await reader.goto(contract)
  await reader.getByTestId("canvas").getByRole("heading", { name: /Scope and deliverables/ }).waitFor()
  assert.equal(await pane(reader).count(), 0)
  await original.getByRole("link", { name: "Open recorded revision 1", exact: true }).click()
  await owner.waitForURL(/\?revision=1&clause=clause-[a-f0-9-]+$/)
  await owner.getByTestId("canvas").getByRole("heading", { name: /Scope and deliverables/ }).waitFor()
  assert.equal(await pane(owner).count(), 0)
} finally {
  await browser.close()
}
