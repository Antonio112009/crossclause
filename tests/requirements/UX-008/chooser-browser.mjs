// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const title = page => page.getByLabel("Contract title", { exact: true })
const recent = page => page.getByRole("region", { name: "Recently used starters", exact: true })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage({ viewport: { width: 820, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Statements project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Statements project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitedEditor = { email: "editor@example.test", name: "Fixture Editor", role: "editor", password }
  await registerColleague(owner, editor, invitedEditor)
  await enrolFirstSession(editor, { origin, ...invitedEditor })
  const invitedReader = { email: "reader@example.test", name: "Fixture Reader", role: "reader", password }
  await registerColleague(owner, reader, invitedReader)
  await enrolFirstSession(reader, { origin, ...invitedReader })

  await editor.goto(project)
  await editor.getByRole("link", { name: "New contract", exact: true }).click()
  await editor.getByRole("heading", { name: "New contract", exact: true }).waitFor()
  const chooser = editor.url()
  await editor.getByText("Browser Fixture Studio · Statements project", { exact: true }).waitFor()
  const methods = editor.getByRole("region", { name: "How would you like to start?", exact: true })
  assert.equal(await methods.getByRole("listitem").count(), 5)
  assert.equal(await methods.getByRole("link").count(), 3)
  assert.equal(await methods.getByText("Unavailable", { exact: true }).count(), 2)
  assert.equal(await recent(editor).count(), 0)
  await reader.goto(project)
  assert.equal(await reader.getByRole("link", { name: "New contract", exact: true }).count(), 0)
  assert.equal((await reader.request.get(chooser)).status(), 404)
  assert.equal((await reader.request.get(chooser + "?method=copy")).status(), 404)

  await methods.getByRole("link", { name: /^Blank draft/ }).click()
  await title(editor).fill("Abandoned draft")
  await editor.getByRole("link", { name: "Cancel", exact: true }).click()
  await editor.getByText("No contracts yet.", { exact: true }).waitFor()

  await editor.goto(chooser)
  await methods.getByRole("link", { name: /^Blank draft/ }).click()
  await editor.getByRole("heading", { name: "Blank draft", level: 1, exact: true }).waitFor()
  await title(editor).fill("Empty terms")
  await button(editor, "Create blank draft").click()
  await editor.getByRole("heading", { name: "Empty terms", level: 1, exact: true }).waitFor()

  await editor.goto(chooser)
  await methods.getByRole("link", { name: /^Starter template/ }).click()
  await editor.getByRole("link", { name: "Statement of Work (SOW)", exact: true }).click()
  const starter = editor.getByRole("region", { name: "Statement of Work (SOW)", exact: true })
  await title(starter).fill("Staged services contract")
  await starter.getByLabel("Governing law", { exact: true }).selectOption("SC")
  await starter.getByRole("status").filter({ hasText: /The draft will record Scotland/ }).waitFor()
  await button(starter, "Create from this template").click()
  await editor.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const draft = editor.url()
  await editor.getByText("Governing law · Scotland", { exact: true }).waitFor()

  await editor.goto(chooser)
  await recent(editor).getByRole("link", { name: /^Statement of Work/ }).waitFor()
  assert.equal(await recent(editor).getByRole("link").count(), 1)
  await owner.goto(chooser)
  assert.equal(await recent(owner).count(), 0)

  await methods.getByRole("link", { name: /^Copy a snapshot/ }).click()
  await editor.getByText("Name a snapshot in this project to use it as a source.", { exact: true }).waitFor()
  const copies = editor.url()
  await editor.goto(draft + "/versions")
  await editor.getByLabel("Snapshot name for revision 1", { exact: true }).fill("Services outline")
  await button(editor, "Save snapshot").click()
  await editor.getByRole("link", { name: "Open snapshot Services outline", exact: true }).waitFor()
  await editor.goto(copies)
  assert.equal(await editor.getByRole("link", { name: "Empty terms", exact: true }).count(), 0)
  const source = editor.getByRole("link", { name: "Staged services contract", exact: true })
  await source.click()
  await editor.getByText("Create a draft from this snapshot", { exact: true }).click()
  await editor.getByLabel("New draft title", { exact: true }).fill("Second engagement")
  await button(editor, "Create copy").click()
  await editor.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  assert.notEqual(editor.url(), draft)
  await editor.getByRole("heading", { name: "Second engagement", level: 1, exact: true }).waitFor()
  await editor.goto(chooser)
  assert.equal(await recent(editor).getByRole("link").count(), 1)
} finally {
  await browser.close()
}
