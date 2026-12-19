// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

const group = (page, name = "Linked definitions") => page.getByRole("region", { name, exact: true })
const linked = page => page.getByRole("checkbox", { name: "Group linked definitions", exact: true })
const empty = page => page.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
const query = '"violet port instruction"'

async function search(page, value = query) {
  await page.getByLabel("Words or quoted phrase", { exact: true }).fill(value)
  const submit = page.getByRole("button", { name: "Search", exact: true })
  const [response] = await Promise.all([
    page.waitForResponse(result => result.request().method() === "POST" && Boolean(result.request().headers()["next-action"])),
    submit.click(),
  ])
  await response.finished()
  await submit.waitFor()
}

async function makeDefinition(scope, name, meaning) {
  assert(await createContract(pool, scope, name + " agreement", undefined, { code: "EW", customName: null }))
  const { draft } = await readContract(pool, scope)
  const [source] = draft.order
  const term = "clause-" + randomUUID()
  const reference = { type: "reference", attrs: { target: term, relationship: "definition" } }
  draft.order.push(term)
  draft.clauses[term] = {
    type: "doc", attrs: { title: name },
    content: [{ type: "paragraph", content: [{ type: "text", text: meaning }] }],
  }
  draft.clauses[source].content = [
    { type: "paragraph", content: [reference] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [reference] }] }] },
  ]
  const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })
  assert.equal(saved.revision, 2)
  return { draft, source, term, at: saved.savedAt }
}

try {
  const owner = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = {
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: new URL(organisation).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID(),
  }
  const hidden = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Visible linked definitions"))
  assert(await createProject(pool, hidden, hidden.projectId, "Private linked definitions"))
  const title = "Clearance Window"
  const meaning = "A violet port instruction sets the start of the inspection window."
  const visible = await makeDefinition(scope, title, meaning)
  const restricted = await makeDefinition(hidden, "Private term", "A violet port instruction belongs to a private fixture.")
  const project = organisation + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const colleague = { email: "definitions-reader@example.test", name: "Synthetic definition reader", password, role: "reader" }
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })

  const searchUrl = organisation + "/search"
  await reader.goto(searchUrl)
  await search(reader)
  await group(reader, "Clauses").getByRole("link", { name: /Clearance Window/ }).waitFor()
  assert.equal(await group(reader).count(), 0)
  await linked(reader).check()
  await search(reader)
  const hit = group(reader).getByRole("link", { name: /Clearance Window/ })
  await hit.getByText(/violet port instruction/).waitFor()
  assert.equal(await group(reader).getByRole("link").count(), 1)
  await reader.getByRole("status").getByText("1 match found.", { exact: true }).waitFor()
  const href = new URL(project).pathname + "/contracts/" + scope.contractId + "?revision=2&clause=" + visible.term
  assert.equal(await hit.getAttribute("href"), href)
  assert.equal((await reader.request.get(
    organisation + "/projects/" + hidden.projectId + "/contracts/" + hidden.contractId + "?revision=2&clause=" + restricted.term
  )).status(), 404)

  await search(reader, '"clearance window"')
  await hit.waitFor()
  await hit.click()
  await reader.waitForURL(origin + href)
  await reader.getByTestId("canvas").getByText(meaning, { exact: true }).waitFor()

  await owner.goto(searchUrl)
  await linked(owner).check()
  await owner.getByLabel("Project", { exact: true }).selectOption(scope.projectId)
  const end = owner.getByLabel("To date (UTC)", { exact: true })
  await end.fill(new Date(visible.at.getTime() - 86_400_000).toISOString().slice(0, 10))
  await search(owner)
  await empty(owner)
  await end.fill(visible.at.toISOString().slice(0, 10))
  await search(owner)
  assert.equal(await group(owner).getByRole("link").count(), 1)
  await end.fill("")

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await reader.goto(searchUrl)
  await linked(reader).check()
  await search(reader)
  await empty(reader)
  await reader.getByRole("checkbox", { name: "Include archived projects", exact: true }).check()
  await search(reader)
  await hit.getByText(/Archived project/).waitFor()
  assert.equal(await group(reader).getByRole("checkbox").count(), 0)
  assert.equal(await hit.getAttribute("href"), href)
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")

  const { draft, source, term } = visible
  draft.clauses[source].content = [{ type: "paragraph", content: [{ type: "reference", attrs: { target: term } }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).revision, 3)
  await search(reader)
  const clauseHit = group(reader, "Clauses").getByRole("link", { name: /Clearance Window/ })
  await clauseHit.waitFor()
  assert.equal(await group(reader).count(), 0)
  assert.equal(await clauseHit.getAttribute("href"), href.replace("revision=2", "revision=3"))
  await reader.goto(origin + href)
  await reader.getByTestId("canvas").getByText(meaning, { exact: true }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
