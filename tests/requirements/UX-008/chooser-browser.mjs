// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"
import { createContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const button = (page, name) => page.getByRole("button", { name, exact: true })
const title = page => page.getByLabel("Contract title", { exact: true })
const recent = page => page.getByRole("region", { name: "Recently used templates", exact: true })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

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
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const ownerScope = { organisationId, projectId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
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
  const recentStarter = recent(editor).getByRole("link", { name: /^Statement of Work/ })
  await recentStarter.waitFor()
  const starterLink = new URL(await recentStarter.getAttribute("href"), origin)
  assert.equal(starterLink.searchParams.get("version"), "1")
  await recentStarter.click()
  await starter.getByText("Version", { exact: true }).waitFor()
  await starter.getByText("1", { exact: true }).waitFor()
  const staleStarter = new URL(starterLink)
  staleStarter.searchParams.set("version", "999")
  assert.equal((await editor.request.get(staleStarter.href)).status(), 404)
  staleStarter.searchParams.set("version", "1")
  staleStarter.searchParams.append("version", "2")
  assert.equal((await editor.request.get(staleStarter.href)).status(), 404)
  await editor.goto(chooser)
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

  const outlineName = "Synthetic local outline"
  await editor.goto(project + "/templates/project")
  await editor.getByText("Create a template outline", { exact: true }).click()
  await editor.getByLabel("Template name", { exact: true }).fill(outlineName)
  await editor.getByLabel("Clause headings, one per line", { exact: true }).fill("Scope of work\nDelivery evidence")
  await button(editor, "Save template outline").click()
  const outline = editor.getByRole("region", { name: outlineName, exact: true })
  await outline.waitFor()
  await title(outline).fill("Draft from the local outline")
  await button(outline, "Create from this outline").click()
  await editor.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  await editor.goto(chooser)
  const history = recent(editor).getByRole("link")
  assert.equal(await history.count(), 2)
  assert.match(await history.first().textContent(), /Synthetic local outline/)
  const templateLink = new URL(await history.first().getAttribute("href"), origin)
  assert.equal(templateLink.searchParams.get("version"), "1")
  await history.first().click()
  await outline.getByText("Version 1", { exact: true }).waitFor()
  await outline.getByText("Delivery evidence", { exact: true }).waitFor()
  templateLink.searchParams.set("version", "999")
  assert.equal((await editor.request.get(templateLink.href)).status(), 404)
  await owner.goto(chooser)
  assert.equal(await recent(owner).count(), 0)

  await editor.goto(origin + "/workspace")
  await editor.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(editor, "Apply language").click()
  await editor.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await editor.goto(chooser)
  const russianMethods = editor.getByRole("region", { name: "Как вы хотите начать?", exact: true })
  await editor.getByRole("heading", { name: "Новый договор", exact: true }).waitFor()
  assert.equal(await russianMethods.evaluate(region => region.closest("[lang]").lang), "ru")
  assert.equal(await russianMethods.getByText("Недоступно", { exact: true }).count(), 2)
  const russianRecents = editor.getByRole("region", { name: "Недавно использованные шаблоны", exact: true })
  const russianStarter = russianRecents.getByRole("link", { name: /^Statement of Work.*Версия 1/ })
  assert.equal(new URL(await russianStarter.getAttribute("href"), origin).href, starterLink.href)
  await russianRecents.getByRole("link", { name: /^Synthetic local outline.*Версия 1/ }).waitFor()
  await russianMethods.getByRole("link", { name: /^Пустой черновик/ }).click()
  await editor.getByLabel("Название договора", { exact: true }).fill("Synthetic cancelled Russian draft")
  await editor.getByLabel("Применимое право", { exact: true }).waitFor()
  await editor.getByRole("link", { name: "Отмена", exact: true }).click()
  await editor.getByRole("heading", { name: "Statements project", exact: true }).waitFor()
  assert.equal(await editor.getByText("Synthetic cancelled Russian draft", { exact: true }).count(), 0)
  await editor.goto(chooser)
  await russianMethods.getByRole("link", { name: /^Скопировать сохранённую версию/ }).click()
  await editor.getByRole("heading", { name: "Выберите исходный договор", exact: true }).waitFor()
  await editor.getByRole("link", { name: "Staged services contract", exact: true }).waitFor()

  const access = await listProjectAccess(pool, ownerScope)
  const actorId = access.find(person => person.email === invitedEditor.email)?.id
  assert(actorId)
  for (const id of ["nda", "consultancy", "sow"]) {
    assert(await createContract(pool, { ...ownerScope, actorId, contractId: randomUUID() }, `Recent ${id}`, { id, version: 1 }))
  }
  await editor.goto(chooser)
  const links = await russianRecents.getByRole("link").evaluateAll(rows => rows.map(row => {
    const { searchParams } = new URL(row.href)
    return [searchParams.get("template"), searchParams.get("version")]
  }))
  assert.deepEqual(links, [["sow", "1"], ["consultancy", "1"], ["nda", "1"]])

  const otherScope = { ...ownerScope, projectId: randomUUID() }
  assert(await createProject(pool, ownerScope, otherScope.projectId, "Separate recents project"))
  assert(await createContract(pool, { ...otherScope, contractId: randomUUID() }, "Other project only", { id: "saas", version: 1 }))
  const otherChoice = project.replace(projectId, otherScope.projectId) + "/contracts/new"
  await owner.goto(otherChoice)
  await recent(owner).getByRole("link", { name: /^SaaS/ }).waitFor()
  await owner.goto(chooser)
  assert.equal(await recent(owner).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
