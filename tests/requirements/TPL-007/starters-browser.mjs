// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { findStarterTemplate } from "../../../src/lib/starter-templates.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const canvas = page => page.getByTestId("canvas")
const saved = page => page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
const list = page => page.getByRole("navigation", { name: "Starter template list" })

async function createDraft(page, title) {
  await page.getByLabel("Contract title", { exact: true }).fill(title)
  await button(page, "Create from this template").click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  await canvas(page).getByRole("heading", { name: /Change control/ }).waitFor()
  return page.url()
}

async function checkCatalogueUpdate(contractUrl) {
  const [, , organisationId, , projectId, , contractId] = new URL(contractUrl).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
  const starter = findStarterTemplate("sow")
  const { version, clauses } = starter
  try {
    const original = await readContract(pool, scope)
    assert.equal(original.starterVersion, version)

    starter.version += 1
    starter.clauses = [...clauses, "New starter clause"]
    const newScope = { ...scope, contractId: randomUUID() }
    const upgraded = await createContract(pool, newScope, "Draft from the revised starter",
      { id: starter.id, version: starter.version })
    assert(upgraded)
    const stored = await readContract(pool, newScope)
    assert.equal(stored.starterVersion, starter.version)
    assert.equal(stored.draft.order.length, starter.clauses.length)
    assert.deepEqual(await readContract(pool, scope), original)
  } finally {
    starter.version = version
    starter.clauses = clauses
    await pool.end()
  }
}

const browser = await chromium.launch()
try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Starter fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Starter fixture project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const collaborator = { email: "editor@example.test", name: "Synthetic Editor", role: "editor", password }
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, editor, collaborator)
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(editor, { origin, ...collaborator })
  await enrolFirstSession(reader, { origin, ...invitee })

  await editor.goto(project)
  await editor.getByRole("link", { name: "Browse starter templates", exact: true }).click()
  await editor.getByRole("heading", { name: "Starter templates", exact: true }).waitFor()
  assert.equal(await list(editor).getByRole("link").count(), 12)
  assert.equal((await reader.request.get(editor.url())).status(), 404)
  const statement = list(editor).getByRole("link", { name: "Statement of Work (SOW)", exact: true })
  await statement.click()
  const preview = editor.getByRole("region", { name: "Statement of Work (SOW)", exact: true })
  await preview.waitFor()
  const selected = editor.url()
  assert.equal(await statement.getAttribute("aria-current"), "page")
  await preview.locator(".template-facts").getByText("England and Wales", { exact: true }).waitFor()
  await preview.getByText("Unreviewed structure", { exact: true }).waitFor()
  await preview.getByText("What evidence will confirm acceptance?", { exact: true }).waitFor()
  await preview.getByText("Acceptance contacts", { exact: true }).waitFor()
  await editor.getByLabel("Governing law", { exact: true }).selectOption("SC")
  await preview.getByRole("status").getByText(/This starter is scoped to England and Wales/).waitFor()
  const first = await createDraft(editor, "Synthetic SOW draft")
  assert.equal(await canvas(editor).locator(".clause-body p").count(), 7)
  assert((await canvas(editor).locator(".clause-body").allTextContents()).every(value => value.trim() === ""))
  await editor.getByText("Governing law · Scotland", { exact: true }).waitFor()

  await canvas(editor).locator(".clause-body p").first().click()
  const entered = "Synthetic client information used in this draft alone."
  await editor.keyboard.insertText(entered)
  await canvas(editor).getByText(entered, { exact: true }).waitFor()
  await saved(editor)
  await editor.locator(".contract-status-details").getByRole("link").click()
  await editor.getByText("Starter template Statement of Work (SOW) · Version 1", { exact: true }).waitFor()

  await editor.goto(selected)
  await editor.getByLabel("Governing law", { exact: true }).selectOption("EW")
  assert.equal(await preview.getByRole("status").getByText(/This starter is scoped/).count(), 0)
  const second = await createDraft(editor, "Independent SOW draft")
  assert.notEqual(first, second)
  assert((await canvas(editor).locator(".clause-body").allTextContents()).every(value => value.trim() === ""))
  await editor.getByText("Governing law · England and Wales", { exact: true }).waitFor()
  await editor.goto(first)
  await canvas(editor).getByText(entered, { exact: true }).waitFor()
  await editor.getByText("Governing law · Scotland", { exact: true }).waitFor()
  await checkCatalogueUpdate(first)
} finally {
  await browser.close()
}
