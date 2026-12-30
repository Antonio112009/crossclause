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
const map = page => page.getByRole("region", { name: "Project link map", exact: true })
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const list = page => map(page).getByRole("navigation", { name: "Clauses", exact: true })
const column = (page, name) => map(page).getByRole("region", { name, exact: true })
const selected = page => column(page, "Selected clause").getByRole("heading", { level: 4 }).textContent()
const cards = async (page, name) => (await column(page, name).getByRole("button").allInnerTexts()).map(card => card.replace(/\s*\n+\s*/g, " | "))
const card = (page, name, title) => column(page, name).getByRole("button").filter({ has: page.getByText(title, { exact: true }) })
const group = (page, title) => list(page).getByRole("region", { name: title, exact: true })
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
const paragraph = (...content) => ({ type: "paragraph", content })
const text = value => ({ type: "text", text: value })
const link = target => ({ type: "reference", attrs: { target } })
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
const contracts = page => map(page).locator(".react-flow__node-contract")
const clauses = page => map(page).locator(".react-flow__node-clause")
const details = page => column(page, "Clause details")
const impact = page => button(map(page), "Edit impact").click()

async function openProjectMap(editor, href, title) {
  const [page] = await Promise.all([editor.waitForEvent("popup"), editor.getByRole("link", { name: "Show the whole project", exact: true }).click()])
  page.setDefaultTimeout(7500)
  await clauses(page).getByRole("button", { name: new RegExp(title) }).waitFor()
  assert.equal(await details(page).count(), 0)
  await impact(page)
  assert.equal(await selected(page), title)
  assert.equal(new URL(page.url()).pathname, new URL(href + "/map").pathname)
  return page
}

async function exploreGraph(page) {
  const graph = map(page)
  await button(graph, "Expand “Letter of intent”").waitFor()
  assert.equal(await contracts(page).count(), 4)
  assert.equal(await clauses(page).count(), 0)
  await graph.locator(".react-flow__edge").nth(1).waitFor({ state: "attached" })
  await capture(page, "project-graph")

  // The two contracts share clause identifiers. Expand both ends of the same reference.
  await button(graph, "Expand “Statement of work”").click()
  const fees = clauses(page).getByRole("button", { name: /Fees/ })
  await fees.waitFor()
  await button(graph, "Expand “Price schedule”").click()
  const rates = clauses(page).getByRole("button", { name: /Rates/ })
  await rates.waitFor()
  assert.equal(await clauses(page).count(), 6)
  await button(graph, "Collapse “Statement of work”").click()
  await fees.waitFor({ state: "hidden" })
  assert.equal(await clauses(page).count(), 3)
  await button(graph, "Expand “Statement of work”").click()
  await fees.waitFor()

  // Check the group's position in graph coordinates, independent of viewport zoom.
  const schedule = contracts(page).filter({ hasText: "Price schedule" })
  const grip = schedule.locator(".graph-grip")
  await grip.hover()
  const box = await grip.boundingBox()
  const position = () => schedule.evaluate(node => getComputedStyle(node).transform)
  const before = await position()
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 36, box.y + box.height / 2 + 24, { steps: 6 })
  await page.mouse.up()
  const moved = await position()
  assert.notEqual(moved, before)
  await rates.click()
  await details(page).getByText(/Rates stay within/).first().waitFor()
  assert.equal(await position(), moved)
  await button(graph, "Collapse “Statement of work”").waitFor()
  await capture(page, "project-graph-details")
  await button(graph, "Show reference chain").click()
  await button(graph, "All contracts").waitFor()
  assert.equal(await clauses(page).count(), 2)
  assert.equal(await contracts(page).count(), 2)
  const [conversation] = await Promise.all([page.waitForEvent("popup"),
    details(page).getByRole("link", { name: "Discuss in chat" }).click()])
  await conversation.getByRole("region", { name: "Chat", exact: true }).getByRole("textbox", { name: "Ask about this agreement" }).waitFor({ timeout: 7500 })
  await conversation.close()
  await button(graph, "All contracts").click()
  await details(page).getByRole("button", { name: /close/i }).click()

  // The only match is past the old excerpt limit in a collapsed, external contract.
  await button(graph, "Expand “Zephyrine agreement”").waitFor()
  const search = graph.locator("input[type=search]")
  await search.fill("vellichor")
  await graph.getByRole("button", { name: /Ombrant ceiling/ }).click()
  await button(graph, "Clear clause search").click()
  assert.equal(await search.inputValue(), "")
  await clauses(page).getByRole("button", { name: /Ombrant ceiling/ }).waitFor()
  await details(page).getByText(/The ceiling is vellichor\./).first().waitFor()
  await details(page).getByRole("link", { name: "Open “Ombrant ceiling” in the text", exact: true }).waitFor()
  await capture(page, "project-graph-search")
  await details(page).getByRole("button", { name: /close/i }).click()
  await details(page).waitFor({ state: "hidden" })
  await impact(page)
  assert.equal(await selected(page), "Ombrant ceiling")
  await button(graph, "Reference graph").click()
  await contracts(page).first().waitFor()
}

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
  const ceiling = "Each order counts towards the agreed annual limit. ".repeat(8) + "The ceiling is vellichor."
  await store(terms, "Zephyrine agreement", { [cap]: ["Ombrant ceiling", text(ceiling)] })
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
  await button(owner, "Edit impact").click()
  const whole = await openProjectMap(owner, projectHref, "Fees")
  assert.deepEqual(await cards(whole, "Relies on"), [
    "Price schedule · clause 2 | Rates | After Clause 2 the client pays the scheduled rates. | Obligation dependency",
    "Statement of work · clause 2 | Testing | After Clause 2 the client pays the scheduled rates.",
  ])
  await card(whole, "Relies on", "Rates").click()
  await card(whole, "Relies on", "Ombrant ceiling").click()
  await column(whole, "What to check").getByText("Check 2 clauses after an edit. 2 of them are in other contracts.", { exact: true }).waitFor()
  assert.deepEqual(await cards(whole, "What to check"), [
    "Price schedule · clause 2 | Rates | Rates stay within the agreed ceiling. | Obligation dependency",
    "Statement of work · clause 3 | Fees | Via Rates",
  ])
  await group(whole, "Zephyrine agreement").getByText("Project: Quillon project", { exact: true }).waitFor()
  await group(whole, "Letter of intent").getByRole("button", { name: /Intent/ }).waitFor()
  await capture(whole, "project-map")

  // The list holds every clause of the project and works from the keyboard, across contracts.
  assert.equal(await group(whole, "Price schedule").getByRole("button").count(), 3)
  await group(whole, "Price schedule").getByRole("button", { name: /Index/ }).focus()
  for (const [key, title] of [["ArrowUp", "Rates"], ["End", "Ombrant ceiling"], ["Home", "Intent"]]) {
    await whole.keyboard.press(key)
    await whole.keyboard.press("Enter")
    assert.equal(await selected(whole), title)
  }
  await column(whole, "Relies on").getByText("This clause refers to no other clause.", { exact: true }).waitFor()
  await group(whole, "Statement of work").getByRole("button", { name: /Fees/ }).click()

  // The columns stay side by side at 1024 px and stack on a narrow screen.
  for (const [width, beside] of [[1024, true], [390, false]]) {
    await whole.setViewportSize({ width, height: 800 })
    const [middle, side] = [await column(whole, "Selected clause").boundingBox(), await column(whole, "What to check").boundingBox()]
    assert.equal(side.x >= middle.x + middle.width, beside, `columns at ${width} px`)
    const flow = map(whole).locator("svg.link-flow")
    await flow.waitFor({ state: beside ? "visible" : "hidden" })
    if (beside) {
      // A horizontal SVG path can have zero height and still draw a visible stroke.
      await whole.waitForFunction(() => {
        const edges = [...document.querySelectorAll("svg.link-flow path.link-edge")]
        return edges.length === 2 && edges.every(edge => edge.getTotalLength() > 0 && getComputedStyle(edge).stroke !== "none")
      })
    }
    assert(await fits(whole), `page width at ${width} px`)
    await capture(whole, `project-map-${width}`)
  }

  // Back includes the initial selection even when no clause was requested in the URL.
  await whole.goto(projectHref + "/map")
  await impact(whole)
  const initial = await selected(whole)
  await column(whole, "Relies on").getByRole("button").first().click()
  assert.notEqual(await selected(whole), initial)
  await button(map(whole), `Back to “${initial}”`).click()
  assert.equal(await selected(whole), initial)

  await whole.setViewportSize({ width: 1440, height: 900 })
  await whole.goto(projectHref + "/map")
  await exploreGraph(whole)
  for (const contract of [sow, schedule, terms, unlinked]) assert.equal((await readContract(pool, contract)).revision, 2)

  // Follow the current selection from the editor, including a clause in another project.
  const relies = owner.getByRole("region", { name: "Relies on", exact: true })
  await relies.getByRole("button", { name: /Rates/ }).click()
  const ratesMap = await openProjectMap(owner, projectHref, "Rates")
  assert.equal(new URL(ratesMap.url()).searchParams.get("contract"), schedule.contractId)
  await ratesMap.close()
  await relies.getByRole("button", { name: /Ombrant ceiling/ }).click()
  const outsideMap = await openProjectMap(owner, projectHref, "Ombrant ceiling")
  await group(outsideMap, "Zephyrine agreement").getByText("Project: Quillon project", { exact: true }).waitFor()
  await outsideMap.close()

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
  await impact(reader)
  await card(reader, "Relies on", "Rates").click()
  await card(reader, "Relies on", "Ombrant ceiling").click()
  await map(reader).getByRole("link", { name: "Open “Ombrant ceiling” in the text", exact: true }).click()
  await reader.waitForURL(`${workspace}/projects/${framework.projectId}/contracts/${terms.contractId}?clause=${cap}`)

  const person = (await listProjectAccess(pool, framework)).find(item => item.email === colleague.email)
  assert(await revokeProjectAccess(pool, framework, person.id, person.grantVersion))
  // Browser history must not bring the earlier map back.
  await reader.goBack()
  await button(map(reader), "Expand “Letter of intent”").waitFor()
  assert.equal(await contracts(reader).count(), 3)
  assert.doesNotMatch(await map(reader).innerText(), /Zephyrine|Quillon|Ombrant|vellichor/)
  await impact(reader)
  await group(reader, "Zephyrine agreement").waitFor({ state: "detached" })
  await group(reader, "Statement of work").getByRole("button", { name: /Fees/ }).click()
  await card(reader, "Relies on", "Rates").click()
  await column(reader, "Relies on").getByText("This clause refers to no other clause.", { exact: true }).waitFor()
  assert.equal(await list(reader).getByRole("img", { name: "Has an unresolved link", exact: true }).count(), 0)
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
  assert.equal((await reader.request.get(`${workspace}/projects/${framework.projectId}/map/data`)).status(), 404)
  const data = await reader.request.get(`${projectHref}/map/data`)
  assert.equal(data.headers()["cache-control"], "private, no-store")
  assert.doesNotMatch(await data.text(), /Zephyrine|Quillon|Ombrant|vellichor/)

  // Removing the destination leaves a named clause to repair.
  const latest = await readContract(pool, schedule)
  const { [fees]: removed, ...clauses } = latest.draft.clauses
  assert(removed)
  assert.equal((await saveContract(pool, schedule, { base: latest.revision, requestId: randomUUID(),
    draft: { order: latest.draft.order.filter(id => id !== fees), clauses } })).status, "saved")
  await reader.goto(started)
  await impact(reader)
  await map(reader).getByText("“scheduled rates” leads to a removed clause.", { exact: true }).waitFor()
  await map(reader).getByRole("link", { name: "Open “Fees” in the text", exact: true }).click()
  await reader.waitForURL(`${sowHref}?clause=${fees}`)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
