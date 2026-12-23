// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { readProjectLinkMap } from "../../../src/server/project-link-map.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseDocumentView } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const screenshots = process.env.CROSSCLAUSE_LINK_MAP_SCREENSHOTS
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const map = page => page.getByRole("region", { name: "Project link map", exact: true })
const column = (page, title) => map(page).getByRole("region", { name: title, exact: true })
const panel = page => map(page).getByRole("complementary", { name: "Clause links", exact: true })
const steps = page => panel(page).getByRole("list", { name: "Steps in the chain", exact: true }).getByRole("heading").allTextContents()
const next = page => panel(page).getByRole("region", { name: "Refers to", exact: true })
const affected = page => panel(page).getByRole("region", { name: "Affected by a change", exact: true })
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
const paragraph = (...content) => ({ type: "paragraph", content })
const text = value => ({ type: "text", text: value })
const link = target => ({ type: "reference", attrs: { target } })
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function store(scope, title, clauses) {
  assert(await createContract(pool, scope, title))
  const order = Object.keys(clauses)
  const draft = { order, clauses: Object.fromEntries(Object.entries(clauses).map(([id, [name, ...content]]) =>
    [id, { type: "doc", attrs: { title: name }, content: [paragraph(...content)] }])) }
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).revision, 2)
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const project = async name => {
    const scope = { organisationId, actorId, projectId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    return scope
  }
  const orders = await project("Orders")
  const framework = await project("Quillon project")
  const contract = scope => ({ ...scope, contractId: randomUUID() })
  const [sow, schedule, terms, unlinked] = [contract(orders), contract(orders), contract(framework), contract(orders)]
  const ids = () => "clause-" + randomUUID()
  // The first two contracts share these identifiers, as copies do.
  const [parties, fees, tests] = [ids(), ids(), ids()]
  const cap = ids()
  const [toSchedule, toTerms] = [randomUUID(), randomUUID()]
  const reference = (id, wording) => ({ type: "textVariable", attrs: referenceVariable(id, wording) })
  await store(terms, "Zephyrine agreement", { [cap]: ["Ombrant ceiling", text("The ceiling is vellichor.")] })
  await store(schedule, "Price schedule", {
    [parties]: ["Definitions", text("Synthetic definitions.")],
    [fees]: ["Rates", text("Rates stay within "), reference(toTerms, "the agreed ceiling"), text(".")],
    [tests]: ["Index", text("Synthetic index.")],
  })
  await store(sow, "Statement of work", {
    [parties]: ["Parties", text("Synthetic parties.")],
    [tests]: ["Testing", text("Testing follows "), link(parties), text(".")],
    [fees]: ["Fees", text("After "), link(tests), text(" the client pays the "), reference(toSchedule, "scheduled rates"), text(".")],
  })
  await store(unlinked, "Letter of intent", { [ids()]: ["Intent", text("Synthetic intent.")] })
  const joined = (scope, id, target, clause) => linkContractClause(pool, scope,
    { id, projectId: target.projectId, contractId: target.contractId, clause, revision: 2, relationship: "obligation", wording: "a link" })
  assert(await joined(sow, toSchedule, schedule, fees))
  assert(await joined(schedule, toTerms, terms, cap))
  const projectHref = `${workspace}/projects/${orders.projectId}`
  const sowHref = `${projectHref}/contracts/${sow.contractId}`

  // Follow a chain through three contracts, two of them in this project.
  await owner.goto(sowHref + "?clause=" + fees)
  await owner.locator(".outline-item[aria-current=location]").getByText("Fees", { exact: true }).waitFor()
  await chooseDocumentView(owner, "Link map")
  const [whole] = await Promise.all([owner.waitForEvent("popup"), owner.getByRole("link", { name: "Show the whole project", exact: true }).click()])
  whole.setDefaultTimeout(7500)
  await map(whole).getByText("4 contracts · 4 links", { exact: true }).waitFor()
  assert.deepEqual(await steps(whole), ["Fees"])
  assert.equal(await map(whole).locator(".link-map-lines g").count(), 4)
  await button(next(whole), "Price schedule · clause 2 · Obligation dependency Rates").click()
  await button(next(whole), "Zephyrine agreement · clause 1 · Obligation dependency Ombrant ceiling").click()
  assert.deepEqual(await steps(whole), ["Fees", "Rates", "Ombrant ceiling"])
  assert.deepEqual(await panel(whole).locator("mark").allTextContents(), ["scheduled rates", "the agreed ceiling"])
  assert.deepEqual(await affected(whole).getByRole("button").allInnerTexts(), [
    "Price schedule · clause 2 · Affected directly\nRates",
    "Statement of work · clause 3 · Affected indirectly\nFees\nVia Rates",
  ])
  await column(whole, "Zephyrine agreement").getByText("Project: Quillon project", { exact: true }).waitFor()
  await map(whole).getByText("1 contract has no links: Letter of intent", { exact: true }).waitFor()
  await capture(whole, "project-map")

  // Another branch replaces the later steps.
  await button(panel(whole), "Choose another branch from “Fees”").click()
  await button(next(whole), "Statement of work · clause 2 · Cross-reference Testing").click()
  assert.deepEqual(await steps(whole), ["Fees", "Testing"])

  // Unlinked clauses stay out until requested. The arrow keys move within and between columns.
  assert.equal(await column(whole, "Price schedule").getByRole("button").count(), 1)
  await map(whole).getByRole("checkbox", { name: "Show clauses without links", exact: true }).check()
  assert.equal(await column(whole, "Price schedule").getByRole("button").count(), 3)
  await column(whole, "Price schedule").getByRole("button", { name: /Definitions/ }).focus()
  for (const [key, title] of [["ArrowDown", "Rates"], ["ArrowRight", "Testing"], ["End", "Fees"], ["ArrowLeft", "Index"]]) {
    await whole.keyboard.press(key)
    await whole.keyboard.press("Enter")
    assert.deepEqual(await steps(whole), [title])
  }
  await map(whole).getByRole("checkbox", { name: "Show clauses without links", exact: true }).uncheck()
  await map(whole).getByRole("checkbox", { name: "Obligation dependency", exact: true }).uncheck()
  assert.equal(await map(whole).locator(".link-map-lines g").count(), 2)
  await map(whole).getByRole("checkbox", { name: "Obligation dependency", exact: true }).check()

  // The panel stays beside the map at 1024 px and moves below it on a narrow screen.
  for (const [width, beside] of [[1024, true], [390, false]]) {
    await whole.setViewportSize({ width, height: 800 })
    const [graph, side] = [await map(whole).locator(".link-map-canvas").boundingBox(), await panel(whole).boundingBox()]
    assert.equal(side.x >= graph.x + graph.width - 1, beside, `panel at ${width} px`)
    assert(await fits(whole), `page width at ${width} px`)
    await capture(whole, `project-map-${width}`)
  }

  // A reader of both projects sees the same chain. Without the second project, nothing of it is left.
  const colleague = { email: "map-reader@example.test", name: "Synthetic Project Reader", role: "reader", password }
  await owner.goto(projectHref + "/people")
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  await owner.goto(`${workspace}/projects/${framework.projectId}/people`)
  await reader.goto(await createInvitationLink(owner, colleague))
  await button(reader, "Accept invitation").click()
  await reader.waitForURL(`${workspace}/projects/${framework.projectId}`)
  const started = `${projectHref}/map?${new URLSearchParams({ contract: sow.contractId, clause: fees })}`
  await reader.goto(started)
  await button(next(reader), "Price schedule · clause 2 · Obligation dependency Rates").click()
  await button(next(reader), "Zephyrine agreement · clause 1 · Obligation dependency Ombrant ceiling").click()
  await panel(reader).getByRole("link", { name: "Open “Ombrant ceiling” in the text", exact: true }).click()
  await reader.waitForURL(`${workspace}/projects/${framework.projectId}/contracts/${terms.contractId}?clause=${cap}`)

  const person = (await listProjectAccess(pool, framework)).find(item => item.email === colleague.email)
  assert(await revokeProjectAccess(pool, framework, person.id, person.grantVersion))
  // Browser history must not bring the earlier map back.
  await reader.goBack()
  await map(reader).getByText("3 contracts · 3 links", { exact: true }).waitFor()
  await button(next(reader), "Price schedule · clause 2 · Obligation dependency Rates").click()
  await next(reader).getByText("No further clauses to follow.", { exact: true }).waitFor()
  assert.equal(await map(reader).getByRole("group", { name: "Unresolved links", exact: true }).count(), 0)
  const page = await reader.content()
  const leaked = page.match(/Zephyrine|Quillon|Ombrant|vellichor/)
  assert(!leaked, leaked && page.slice(leaked.index - 200, leaked.index + 200))
  const seen = await readProjectLinkMap(pool, { ...orders, actorId: person.id })
  assert.deepEqual([seen.contracts.length, seen.links.length, seen.unresolved.length], [3, 3, 0])
  assert.doesNotMatch(JSON.stringify(seen), new RegExp(terms.contractId))
  // From the other side, the referring contract is hidden from someone who cannot open its project.
  const inner = await readProjectLinkMap(pool, { ...framework, actorId: person.id })
  assert.deepEqual(inner, { contracts: [], links: [], unresolved: [] })
  assert.equal((await reader.goto(`${workspace}/projects/${framework.projectId}/map`)).status(), 404)

  // Removing the destination leaves a named clause to repair.
  const latest = await readContract(pool, schedule)
  const { [fees]: removed, ...clauses } = latest.draft.clauses
  assert(removed)
  assert.equal((await saveContract(pool, schedule, { base: latest.revision, requestId: randomUUID(),
    draft: { order: latest.draft.order.filter(id => id !== fees), clauses } })).status, "saved")
  await reader.goto(started)
  const broken = map(reader).getByRole("group", { name: "Unresolved links", exact: true })
  await broken.getByText("in “scheduled rates”", { exact: true }).waitFor()
  await broken.getByRole("link", { name: "Statement of work · clause 3 · Fees", exact: true }).click()
  await reader.waitForURL(`${sowHref}?clause=${fees}`)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
