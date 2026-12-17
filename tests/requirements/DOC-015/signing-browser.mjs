// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const body = page => page.getByTestId("canvas").locator(".clause-body")
const versions = page => page.getByRole("region", { name: "Named snapshots", exact: true })
const snapshot = (page, name) => versions(page).getByRole("listitem").filter({ hasText: name })
const declaration = page => page.getByText(/^Declared signed externally on /)

async function changeText(page, text) {
  const paragraph = body(page).locator("p")
  await paragraph.click()
  await paragraph.selectText()
  await page.keyboard.insertText(text)
  await body(page).getByText(text, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
}

async function nameCurrentVersion(page, name, revision) {
  await page.getByRole("link", { name: "Versions", exact: true }).click()
  const snapshotName = page.getByLabel(`Snapshot name for revision ${revision}`, { exact: true })
  assert.equal(await snapshotName.getAttribute("id"), "item-name")
  await snapshotName.fill(name)
  await button(page, "Save snapshot").click()
  const row = snapshot(page, name)
  await row.getByText(name, { exact: true }).waitFor()
  return row
}

const browser = await chromium.launch()
try {
  const owner = await browser.newPage({ viewport: { width: 375, height: 812 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Signing fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Signing fixture project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })

  await owner.goto(project)
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic services agreement")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const source = owner.url()
  await changeText(owner, "Pay £30.")
  const agreed = await nameCurrentVersion(owner, "Agreed version", 2)
  await owner.getByRole("link", { name: "Back to contract", exact: true }).click()
  await changeText(owner, "Pay £60.")
  const later = await nameCurrentVersion(owner, "Later draft", 3)

  const original = "The parties signed this version outside the workspace."
  await agreed.getByText("Record external signing", { exact: true }).click()
  assert.equal(await agreed.locator("input[type=file]").count(), 0)
  await agreed.getByLabel("Signing date", { exact: true }).fill("2026-03-16")
  await agreed.getByLabel("Explanation", { exact: true }).fill(original)
  await button(agreed, "Save declaration").click()
  await agreed.getByText("Declared signed externally on 16 Mar 2026", { exact: true }).waitFor()
  assert.equal(await declaration(later).count(), 0)
  await agreed.getByText("Correct signing declaration", { exact: true }).click()
  await agreed.getByLabel("Signing date", { exact: true }).fill("2026-03-17")
  await agreed.getByLabel("Explanation", { exact: true }).fill("Corrected after checking the signing date.")
  await button(agreed, "Save declaration").click()
  const corrected = "Declared signed externally on 17 Mar 2026"
  await agreed.getByText(corrected, { exact: true }).waitFor()
  await agreed.getByText("Earlier declarations", { exact: true }).click()
  await agreed.getByText(original, { exact: true }).waitFor()
  assert.equal(await agreed.getByText(/^Browser Owner · /).count(), 2)

  await reader.goto(source + "/versions")
  await reader.getByText(corrected, { exact: true }).waitFor()
  assert.equal(await reader.getByText("Correct signing declaration", { exact: true }).count(), 0)
  assert.equal(await reader.getByText("Create a draft from this snapshot", { exact: true }).count(), 0)

  await agreed.getByRole("link", { name: "Open snapshot Agreed version", exact: true }).click()
  await body(owner).getByText("Pay £30.", { exact: true }).waitFor()
  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const xml = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(xml.includes("Pay £30.") && !xml.includes(original) && !xml.includes("Corrected after checking"))

  await owner.goto(source + "/versions")
  await agreed.getByText("Create a draft from this snapshot", { exact: true }).click()
  await agreed.getByLabel("New draft title", { exact: true }).fill("Independent services draft")
  await button(agreed, "Create copy").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  assert.notEqual(owner.url(), source)
  await body(owner).getByText("Pay £30.", { exact: true }).waitFor()
  await changeText(owner, "Pay £90.")
  await owner.getByRole("link", { name: "Versions", exact: true }).click()
  await versions(owner).getByText("No named snapshots yet.", { exact: true }).waitFor()
  assert.equal(await declaration(owner).count(), 0)
  await owner.goto(source)
  await body(owner).getByText("Pay £60.", { exact: true }).waitFor()
  await owner.goto(source + "/versions")
  await agreed.getByText(corrected, { exact: true }).waitFor()
  assert.equal(await declaration(later).count(), 0)
} finally {
  await browser.close()
}
