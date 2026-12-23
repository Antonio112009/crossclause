// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createClauseNote, listContractNotes, recordClauseActivity } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation, withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProjectTemplate, setProjectTemplateAvailability } from "../../../src/server/project-templates.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const results = (page, name) => page.getByRole("region", { name, exact: true })
const noMatches = page => page.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()

async function search(page, query, labels = { query: "Words or quoted phrase", submit: "Search" }) {
  await page.getByLabel(labels.query, { exact: true }).fill(query)
  const [response] = await Promise.all([
    page.waitForResponse(result => result.request().method() === "POST" && Boolean(result.request().headers()["next-action"])),
    button(page, labels.submit).click(),
  ])
  await response.finished()
  await button(page, labels.submit).waitFor()
}

const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const owner = await browser.newPage({ viewport: { width: 375, height: 812 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = owner.url()
  const [, , organisationId] = new URL(organisation).pathname.split("/")
  await owner.getByLabel("Project name").fill("Visible commercial project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Visible commercial project", exact: true }).waitFor()
  const project = owner.url()
  const [, , , , projectId] = new URL(project).pathname.split("/")
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })

  const contractId = randomUUID()
  const scope = { actorId, organisationId, projectId, contractId }
  assert(await createContract(pool, scope, "Staged delivery agreement"))
  const template = await createProjectTemplate(pool, scope, randomUUID(), {
    name: "Supplier delivery outline", purpose: "Use an aperture protocol to record oversight.", headings: ["Definitions", "Inspection"],
  })
  assert(template)
  const { rows: [{ published_at: templatePublished }] } = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT published_at FROM crossclause.project_template WHERE organisation_id = $1 AND project_id = $2 AND template_id = $3 AND version = $4",
    [organisationId, projectId, template.id, template.version],
  ))
  assert(templatePublished instanceof Date)
  const templateDate = templatePublished.toISOString().slice(0, 10)
  const previousDate = new Date(templatePublished.getTime() - 86_400_000).toISOString().slice(0, 10)
  const formattedTemplateDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(templatePublished)
  const templateUrl = `${project}/templates/project?${new URLSearchParams({ template: template.id, version: String(template.version) })}`
  const original = await readContract(pool, scope)
  const [clause] = original.draft.order
  const previous = structuredClone(original.draft)
  previous.clauses[clause].content[0].content = [{ type: "text", text: "The archive-only lantern appears here." }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: previous })).status, "saved")
  const current = structuredClone(original.draft)
  current.clauses[clause].attrs.title = "Delivery and payment"
  current.clauses[clause].content[0].content = [
    { type: "text", text: "Use staged del" }, { type: "text", text: "ivery approval", marks: [{ type: "bold" }] },
    { type: "text", text: " before issuing an invoice." },
  ]
  current.clauses[clause].content.push({
    type: "orderedList", attrs: { start: 5, type: "A" }, content: [{
      type: "listItem", content: [
        { type: "paragraph", content: [{ type: "text", text: "Confirm inspection before signing." }] },
        { type: "bulletList", content: [{ type: "listItem", content: [
          { type: "paragraph", content: [
            { type: "text", text: "Keep the inspection docket" },
            { type: "footnote", attrs: { text: "Repository reference number" } },
          ] },
        ] }] },
      ],
    }],
  })
  const saved = await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: current })
  assert.equal(saved.status, "saved")
  const day = offset => new Date(saved.savedAt.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
  const formattedDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(saved.savedAt)
  const noteText = "Internal staged delivery approval depends on a private corkboard."
  const note = await createClauseNote(pool, scope, { id: randomUUID(), revision: 3, clause, reason: "note", body: noteText })
  assert(note)
  const questionText = "Verify the courier's delivery slot."
  const question = await createClauseNote(pool, scope, {
    id: randomUUID(), revision: 2, clause, reason: "client", body: questionText,
    range: { from: 1, to: "The archive-only lantern appears here".length + 1 },
  })
  assert.equal(question?.selection?.quote, "The archive-only lantern appears here")
  const replyId = randomUUID()
  const replyText = "Attach the quartz escrow receipt to the discussion record."
  assert.equal(await recordClauseActivity(pool, scope, { id: replyId, noteId: note.id, kind: "reply", body: replyText }), "recorded")
  const thread = (await listContractNotes(pool, scope)).find(entry => entry.id === note.id)
  const reply = thread?.activity.find(entry => entry.id === replyId)
  assert(reply)
  const replyDate = new Date(reply.createdAt).toISOString().slice(0, 10)
  const replyAnchor = `reply-${note.id}-${replyId}`
  const hiddenProject = randomUUID()
  assert(await createProject(pool, { actorId, organisationId }, hiddenProject, "Staged delivery private project"))
  const hidden = { ...scope, projectId: hiddenProject, contractId: randomUUID() }
  assert(await createContract(pool, hidden, "Private search agreement"))
  const hiddenDraft = (await readContract(pool, hidden)).draft
  hiddenDraft.clauses[hiddenDraft.order[0]].content[0].content = [{ type: "text", text: "Forest copper proof" }]
  assert.equal((await saveContract(pool, hidden, { requestId: randomUUID(), base: 1, draft: hiddenDraft })).status, "saved")
  const otherOrganisation = randomUUID()
  assert(await createOrganisation(pool, { actorId, organisationId: otherOrganisation }, "Separate search fixture"))
  const other = { ...scope, organisationId: otherOrganisation, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, other, other.projectId, "Staged delivery other company"))
  assert(await createContract(pool, other, "Other organisation agreement"))
  const otherDraft = (await readContract(pool, other)).draft
  otherDraft.clauses[otherDraft.order[0]].content[0].content = [{ type: "text", text: "Foreign amber index" }]
  assert.equal((await saveContract(pool, other, { requestId: randomUUID(), base: 1, draft: otherDraft })).status, "saved")

  await owner.goto(project)
  await owner.getByRole("button", { name: "Workspace menu", exact: true }).click()
  await owner.getByRole("link", { name: "Search project", exact: true }).click()
  await owner.getByRole("heading", { name: "Search Browser Fixture Studio", exact: true }).waitFor()
  assert.equal(await owner.getByLabel("Project", { exact: true }).inputValue(), projectId)
  await search(owner, '"aperture protocol"')
  const templateMatch = results(owner, "Project templates").getByRole("link", { name: /Supplier delivery outline/ })
  await templateMatch.getByText(/Version 1/).waitFor()
  await templateMatch.getByText(/aperture protocol/).waitFor()
  assert.equal(new URL(await templateMatch.getAttribute("href"), origin).href, templateUrl)
  const templateStart = owner.getByLabel("From date (UTC)", { exact: true })
  const templateEnd = owner.getByLabel("To date (UTC)", { exact: true })
  await templateEnd.fill(previousDate)
  await search(owner, '"aperture protocol"')
  await noMatches(owner)
  await templateStart.fill(templateDate)
  await templateEnd.fill(templateDate)
  await search(owner, '"aperture protocol"')
  await templateMatch.getByText(formattedTemplateDate, { exact: false }).waitFor()
  assert.equal(new URL(await templateMatch.getAttribute("href"), origin).href, templateUrl)
  assert.equal(await setProjectTemplateAvailability(pool, scope, template, {
    base: 0, requestId: randomUUID(), withdrawn: true,
  }), "saved")
  await search(owner, '"aperture protocol"')
  await noMatches(owner)
  assert.equal(await setProjectTemplateAvailability(pool, scope, template, {
    base: 1, requestId: randomUUID(), withdrawn: false,
  }), "saved")
  await search(owner, '"aperture protocol"')
  await templateMatch.getByText(formattedTemplateDate, { exact: false }).waitFor()
  await templateMatch.click()
  await owner.waitForURL(templateUrl)
  await owner.getByRole("heading", { name: template.name, exact: true }).waitFor()
  assert.equal((await reader.request.get(templateUrl)).status(), 404)
  await owner.goto(organisation + "/search?project=" + projectId)
  await search(owner, '"staged delivery"')
  await results(owner, "Contracts").getByRole("link", { name: /Staged delivery agreement/ }).waitFor()
  const clauseHit = results(owner, "Clauses").getByRole("link", { name: /Delivery and payment/ })
  await clauseHit.getByText(/staged delivery approval/).waitFor()
  const noteHit = results(owner, "Internal notes").getByRole("link", { name: /private corkboard/ })
  await noteHit.waitFor()
  await owner.getByRole("status").getByText("3 matches found.", { exact: true }).waitFor()
  assert.equal(new URL(owner.url()).searchParams.has("query"), false)
  const start = owner.getByLabel("From date (UTC)", { exact: true })
  const end = owner.getByLabel("To date (UTC)", { exact: true })
  await start.fill(day(0))
  await end.fill(day(0))
  await search(owner, '"staged delivery"')
  await clauseHit.getByText(formattedDate, { exact: false }).waitFor()
  assert.equal(await results(owner, "Contracts").getByRole("link", { name: /Staged delivery agreement/ })
    .getAttribute("href"), new URL(project).pathname + `/contracts/${contractId}?revision=3`)
  await start.fill("")
  await end.fill(day(-1))
  await search(owner, '"staged delivery"')
  assert.equal(await clauseHit.count(), 0)
  await end.fill("")
  await start.fill(day(1))
  await search(owner, '"staged delivery"')
  assert.equal(await clauseHit.count(), 0)
  await end.fill(day(-1))
  await search(owner, '"staged delivery"')
  await owner.getByRole("alert").getByText("Enter a valid date range with the start on or before the end.").waitFor()
  await start.fill("")
  await end.fill("")
  await search(owner, '"staged delivery"')
  await clauseHit.click()
  await owner.waitForURL(project + `/contracts/${contractId}?revision=3&clause=${clause}`)
  await owner.getByTestId("canvas").getByRole("heading", { name: /Delivery and payment/ }).waitFor()

  await owner.goto(organisation)
  await owner.getByRole("button", { name: "Workspace menu", exact: true }).click()
  await owner.getByRole("link", { name: "Search organisation", exact: true }).click()
  await search(owner, '"staged delivery"')
  await results(owner, "Projects").getByRole("link", { name: "Staged delivery private project", exact: true }).waitFor()
  assert.equal(await owner.getByText("Staged delivery other company", { exact: true }).count(), 0)
  await noteHit.click()
  await owner.waitForURL(project + `/contracts/${contractId}/notes#note-${note.id}`)
  await owner.getByText(noteText, { exact: true }).waitFor()
  await owner.goto(organisation + "/search")
  const replyResult = page => results(page, "Discussion replies").getByRole("link", { name: /quartz escrow/ })
  await owner.getByLabel("From date (UTC)", { exact: true }).fill(replyDate)
  await owner.getByLabel("To date (UTC)", { exact: true }).fill(replyDate)
  await search(owner, '"quartz escrow"')
  await owner.getByRole("status").getByText("1 match found.", { exact: true }).waitFor()
  assert.equal(await replyResult(owner).getAttribute("href"), new URL(project).pathname + `/contracts/${contractId}/notes#${replyAnchor}`)
  await replyResult(owner).click()
  await owner.waitForURL(project + `/contracts/${contractId}/notes#${replyAnchor}`)
  await owner.locator(`#${replyAnchor}`).getByText(replyText, { exact: true }).waitFor()
  await owner.goto(organisation + "/search")
  const questionHref = new URL(project).pathname + `/contracts/${contractId}/notes#note-${question.id}`
  const questionHit = results(owner, "Clause questions").getByRole("link", { name: /Check with client/ })
  await search(owner, '"delivery slot"')
  await questionHit.getByText(/delivery slot/).waitFor()
  await questionHit.getByText(/Revision 2 · Open/).waitFor()
  assert.equal(await recordClauseActivity(pool, scope, { id: randomUUID(), noteId: question.id, kind: "resolve" }), "recorded")
  await search(owner, '"archive-only lantern"')
  await owner.getByRole("status").getByText("1 match found.", { exact: true }).waitFor()
  await questionHit.getByText(/Revision 2 · Resolved/).waitFor()
  await questionHit.getByText(/archive-only lantern/).waitFor()
  assert.equal(await questionHit.getAttribute("href"), questionHref)
  await questionHit.click()
  await owner.waitForURL(origin + questionHref)
  const threadLink = owner.locator(`#note-${question.id}`).getByRole("link", { name: "Original revision 2", exact: true })
  assert.equal(await threadLink.getAttribute("href"),
    new URL(project).pathname + `/contracts/${contractId}?revision=2&clause=${clause}&note=${question.id}`)
  assert.equal(await recordClauseActivity(pool, scope, { id: randomUUID(), noteId: question.id, kind: "reopen" }), "recorded")
  await owner.goto(organisation + "/search")
  await search(owner, '"archive-only lantern"')
  await questionHit.getByText(/Revision 2 · Open/).waitFor()
  await search(owner, '"forest copper"')
  await results(owner, "Clauses").getByRole("link", { name: /Private search agreement/ }).waitFor()
  await search(owner, '"foreign amber"')
  await noMatches(owner)

  await reader.goto(organisation + "/search")
  assert.equal(await reader.getByRole("option", { name: "Staged delivery private project", exact: true }).count(), 0)
  await search(reader, '"staged delivery"')
  await reader.getByRole("status").getByText("2 matches found.", { exact: true }).waitFor()
  assert.equal(await results(reader, "Internal notes").count(), 0)
  assert.equal(await reader.getByText(/private corkboard/).count(), 0)
  await search(reader, '"delivery slot"')
  await noMatches(reader)
  await search(reader, '"archive-only lantern"')
  await noMatches(reader)
  assert.equal(await results(reader, "Clause questions").count(), 0)
  assert.equal((await reader.request.get(origin + questionHref)).status(), 404)
  await search(reader, '"quartz escrow"')
  await noMatches(reader)
  assert.equal(await results(reader, "Discussion replies").count(), 0)
  assert.equal((await reader.request.get(project + `/contracts/${contractId}/notes#${replyAnchor}`)).status(), 404)
  await search(reader, '"aperture protocol"')
  await noMatches(reader)
  assert.equal(await results(reader, "Project templates").count(), 0)
  await search(reader, '"inspection docket"')
  const nestedMatch = results(reader, "Clauses").getByRole("link", { name: /Delivery and payment/ })
  await nestedMatch.getByText(/inspection docket/).waitFor()
  assert.equal(await nestedMatch.getAttribute("href"), new URL(project).pathname + `/contracts/${contractId}?revision=3&clause=${clause}`)
  await search(reader, '"repository reference"')
  await nestedMatch.getByText(/Repository reference/).waitFor()
  await search(reader, '"docket inspection"')
  await noMatches(reader)
  const noteDate = note.createdAt.toISOString().slice(0, 10)
  await reader.getByLabel("From date (UTC)", { exact: true }).fill(noteDate)
  await reader.getByLabel("To date (UTC)", { exact: true }).fill(noteDate)
  await search(reader, "corkboard")
  await noMatches(reader)
  await reader.getByLabel("From date (UTC)", { exact: true }).fill("")
  await reader.getByLabel("To date (UTC)", { exact: true }).fill("")
  await search(reader, "lantern")
  await noMatches(reader)

  const historicalContract = project + "/contracts/" + contractId
  const historicalSearch = historicalContract + "/versions/search?revision=2"
  await owner.goto(historicalContract + "/versions")
  await owner.getByRole("link", { name: "Search revision 2", exact: true }).click()
  await owner.waitForURL(historicalSearch)
  await owner.getByRole("heading", { name: "Search revision 2", exact: true }).waitFor()
  await search(owner, '"archive-only lantern"')
  const historyMatch = results(owner, "Matching clauses").getByRole("link", { name: /archive-only lantern/ })
  await historyMatch.waitFor()
  assert.equal(await historyMatch.getAttribute("href"),
    new URL(historicalContract).pathname + `?revision=2&clause=${clause}`)
  assert.equal(owner.url(), historicalSearch)
  await search(owner, '"staged delivery approval"')
  await owner.getByRole("status").getByText("No matching clauses in this revision.", { exact: true }).waitFor()
  assert.equal((await owner.request.get(historicalContract + "/versions/search?revision=999")).status(), 404)

  await reader.goto(historicalSearch)
  await search(reader, "lantern")
  await results(reader, "Matching clauses").getByRole("link", { name: /archive-only lantern/ }).waitFor()
  await search(reader, "corkboard")
  await reader.getByRole("status").getByText("No matching clauses in this revision.", { exact: true }).waitFor()
  assert.equal((await reader.request.get(
    `${organisation}/projects/${hiddenProject}/contracts/${hidden.contractId}/versions/search?revision=2`
  )).status(), 404)
  await reader.goto(organisation + "/search")
  await search(reader, '"forest copper"')
  await noMatches(reader)
  await search(reader, '"approval delivery"')
  await noMatches(reader)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal(await setProjectArchived(pool, hidden, 1, true), "saved")
  assert.equal((await owner.request.get(organisation + "/search?project=" + projectId)).status(), 404)
  await owner.goto(organisation + "/search")
  const projectFilter = owner.getByLabel("Project", { exact: true })
  const include = page => page.getByRole("checkbox", { name: "Include archived projects", exact: true })
  const archivedOption = "Visible commercial project · Archived"
  const archivedClause = page => results(page, "Clauses").getByRole("link", { name: /Delivery and payment/ })
  assert.equal(await projectFilter.getByRole("option", { name: archivedOption, exact: true }).count(), 0)
  await search(owner, '"staged delivery"')
  await noMatches(owner)
  await include(owner).check()
  await projectFilter.selectOption(projectId)
  await search(owner, '"aperture protocol"')
  await noMatches(owner)
  await search(owner, '"staged delivery"')
  await archivedClause(owner).getByText(/Archived project/).waitFor()
  await noteHit.waitFor()
  await search(owner, '"quartz escrow"')
  await replyResult(owner).getByText(/Archived project/).waitFor()
  await search(owner, '"staged delivery"')
  await archivedClause(owner).waitFor()
  assert.equal(await results(owner, "Clauses").getByRole("checkbox").count(), 0)
  assert.equal(await archivedClause(owner).getAttribute("href"), new URL(project).pathname + `/contracts/${contractId}?revision=3&clause=${clause}`)
  await search(owner, "lantern")
  await questionHit.getByText(/Archived project/).waitFor()
  assert.equal(await results(owner, "Clauses").count(), 0)
  await include(owner).uncheck()
  assert.equal(await projectFilter.inputValue(), "")
  await search(owner, '"staged delivery"')
  await noMatches(owner)

  await reader.goto(organisation + "/search")
  await include(reader).check()
  await search(reader, '"staged delivery"')
  await archivedClause(reader).waitFor()
  assert.equal(await results(reader, "Internal notes").count(), 0)
  assert.equal(await reader.getByRole("option", { name: /Staged delivery private project/ }).count(), 0)
  await search(reader, '"forest copper"')
  await noMatches(reader)

  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(owner, "Apply language").click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(organisation + "/search")
  const russianSearch = owner.getByRole("heading", { name: "Поиск в организации «Browser Fixture Studio»", exact: true })
  assert.equal(await russianSearch.evaluate(heading => heading.closest("[lang]").lang), "ru")
  await button(owner, "Выйти").waitFor()
  assert.equal(await owner.locator("html").getAttribute("lang"), "ru")
  const russianLabels = { query: "Слова или фраза в кавычках", submit: "Найти" }
  await owner.getByRole("checkbox", { name: "Включить архивные проекты", exact: true }).check()
  const russianProject = owner.getByLabel("Проект", { exact: true })
  await russianProject.selectOption({ label: "Visible commercial project · В архиве" })
  assert.equal(await russianProject.inputValue(), projectId)
  await search(owner, '"staged delivery"', russianLabels)
  await owner.getByRole("status").getByText("Найдено 3 совпадения.", { exact: true }).waitFor()
  const russianClause = results(owner, "Пункты договора").getByRole("link", { name: /Delivery and payment/ })
  await russianClause.getByText(/staged delivery approval/).waitFor()
  assert.equal(await russianClause.getAttribute("href"), new URL(project).pathname + `/contracts/${contractId}?revision=3&clause=${clause}`)
  await results(owner, "Внутренние заметки").getByText("Внутренняя заметка", { exact: true }).waitFor()
  assert.equal(await owner.getByLabel(russianLabels.query, { exact: true }).inputValue(), '"staged delivery"')
  await search(owner, '"quartz escrow"', russianLabels)
  await results(owner, "Ответы в обсуждениях").getByText("Ответ в обсуждении", { exact: true }).waitFor()
  await search(owner, '"archive-only lantern"', russianLabels)
  const russianQuestion = results(owner, "Вопросы к пунктам").getByRole("link", { name: /Уточнить с клиентом/ })
  await russianQuestion.getByText(/Открыт/).waitFor()
  await search(owner, "--", russianLabels)
  await owner.getByRole("alert").filter({ hasText: "Введите слово или фразу в кавычках." }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
