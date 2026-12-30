// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseDocumentView, viewButton, viewMenu } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const screenshots = process.env.CROSSCLAUSE_LINK_MAP_SCREENSHOTS
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const map = page => page.getByRole("region", { name: "Link map", exact: true })
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const list = page => map(page).getByRole("navigation", { name: "Clauses", exact: true })
const column = (page, name) => map(page).getByRole("region", { name, exact: true })
const selected = page => column(page, "Selected clause").getByRole("heading", { level: 4 }).textContent()
const cards = async (page, name) => (await column(page, name).getByRole("button").allInnerTexts()).map(card => card.replace(/\s*\n+\s*/g, " | "))
const card = (page, name, title) => column(page, name).getByRole("button").filter({ has: page.getByText(title, { exact: true }) })
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
// The ends must meet their own cards even when captions wrap or the filter reorders links.
async function checkEdges(page, direct, indirect = 0) {
  await page.waitForFunction(({ direct, indirect }) => {
    const flow = document.querySelector("svg.link-flow")
    const centre = document.querySelector(".link-selected article").getBoundingClientRect()
    const cards = [...document.querySelectorAll(".link-direct .link-card")]
    const edges = [...flow.querySelectorAll("g:not([data-indirect]) .link-edge")]
    return edges.length === direct && cards.length === direct &&
      flow.querySelectorAll("g[data-indirect] .link-edge").length === indirect && edges.every((edge, i) => {
        const neighbour = cards[i].getBoundingClientRect()
        const [from, to] = neighbour.x < centre.x ? [neighbour, centre] : [centre, neighbour]
        const point = distance => edge.getPointAtLength(distance).matrixTransform(edge.getScreenCTM())
        const start = point(0)
        const end = point(edge.getTotalLength())
        return Math.abs(start.x - from.right) < 2 && Math.abs(end.x - to.left) < 2 &&
          start.y > from.top && start.y < from.bottom && end.y > to.top && end.y < to.bottom
      })
  }, { direct, indirect })
}
const text = value => ({ type: "text", text: value })
const link = (target, attrs) => ({ type: "reference", attrs: { target, ...attrs } })
const paragraph = (...content) => ({ type: "paragraph", content })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage({ viewport: { width: 390, height: 844 } })
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Link map fixture"))
  assert(await createContract(pool, scope, "Synthetic linked agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [main, scopeOfWork, days, acceptance, fees] = draft.order
  const titles = { [main]: "Main agreement", [scopeOfWork]: "Scope", [days]: "Working days", [acceptance]: "Acceptance", [fees]: "Payment" }
  for (const id of draft.order) draft.clauses[id].content = [paragraph(text("Synthetic wording for this clause."))]
  for (const [id, title] of Object.entries(titles)) draft.clauses[id].attrs.title = title
  const removed = `clause-${randomUUID()}`
  draft.clauses[fees].content = [paragraph(text("The client pays within 30 days of "), link(acceptance, { wording: "acceptance" }),
    text(" for the work in "), link(scopeOfWork, { relationship: "obligation" }), text("."))]
  draft.clauses[acceptance].content = [paragraph(text("The client tests the work within five "), link(days, {
    wording: "working days", relationship: "definition" }), text("."))]
  draft.clauses[main].content = [paragraph(text("These terms prevail over "), link(removed, { relationship: "precedence", wording: "the old schedule" }), text("."))]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const contract = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`

  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  const phrase = canvas.getByText(/The client pays within 30 days/)
  await phrase.click()
  await owner.locator(".outline-item[aria-current=location]").getByText("Payment", { exact: true }).waitFor()
  const position = () => canvas.evaluate(element => ({ scroll: element.scrollTop,
    selection: element.querySelector(".tiptap").editor.state.selection.toJSON() }))
  const before = await position()

  await chooseDocumentView(owner, "Link map")
  const graph = map(owner).locator(".react-flow")
  await graph.locator(".react-flow__node-clause").getByRole("button", { name: /Acceptance/ }).click()
  const details = column(owner, "Clause details")
  await details.getByText("The client tests the work within five working days.").waitFor()
  await capture(owner, "clause-graph")
  await details.getByRole("button", { name: /Payment/ }).click()
  await button(map(owner), "Edit impact").click()
  assert.equal(await selected(owner), "Payment")
  assert.equal(await list(owner).getByRole("button").count(), draft.order.length)
  assert.deepEqual(await cards(owner, "Relies on"), [
    "Clause 4 | Acceptance | The client pays within 30 days of acceptance for the work in Clause 2.",
    "Clause 2 | Scope | … within 30 days of acceptance for the work in Clause 2. | Obligation dependency",
  ])
  await column(owner, "What to check").getByText("No clause refers to this one.", { exact: true }).waitFor()
  await checkEdges(owner, 2)
  const search = map(owner).getByRole("searchbox")
  for (const term of ["5", "pAYmEnT", (await map(owner).locator(".clause-code").innerText()).toLowerCase()]) {
    await search.fill(term)
    // The starter also contains "Fees and payment".
    assert.equal(await list(owner).getByRole("button").count(), term === "pAYmEnT" ? 2 : 1)
    assert.equal(await list(owner).getByRole("button", { name: /Payment/ }).count(), 1)
  }
  await search.fill("pAYmEnT")
  await search.press("ArrowDown")
  await owner.keyboard.press("ArrowDown")
  assert(await list(owner).getByRole("button", { name: /Fees and payment/ }).evaluate(node => node === document.activeElement))
  await search.fill("no such heading")
  await list(owner).getByRole("status").waitFor()
  assert.equal(await selected(owner), "Payment")
  await checkEdges(owner, 2)
  await search.press("Escape")
  assert.equal(await list(owner).getByRole("button").count(), draft.order.length)
  await card(owner, "Relies on", "Scope").hover()
  const active = map(owner).locator("svg.link-flow g[data-active]")
  await active.waitFor({ state: "attached" })
  await card(owner, "Relies on", "Acceptance").focus()
  assert(await active.evaluate(group => group === group.parentNode.firstElementChild))
  await capture(owner, "map-branch")

  // A neighbour moves to the middle, so the chain can be followed in both directions and back.
  await card(owner, "Relies on", "Acceptance").click()
  assert.equal(await selected(owner), "Acceptance")
  assert.equal(await owner.evaluate(() => document.activeElement?.textContent), "Acceptance")
  await checkEdges(owner, 2)
  await capture(owner, "map-chain")
  await card(owner, "Relies on", "Working days").click()
  await column(owner, "What to check").getByText("Check 2 clauses after an edit.", { exact: true }).waitFor()
  assert.deepEqual(await cards(owner, "What to check"), [
    "Clause 4 | Acceptance | The client tests the work within five working days. | Definition", "Clause 5 | Payment | Via Acceptance",
  ])
  await column(owner, "Relies on").getByText("This clause refers to no other clause.", { exact: true }).waitFor()
  await checkEdges(owner, 1, 1)
  await capture(owner, "map")
  await button(map(owner), "Back to “Acceptance”").click()
  assert.equal(await selected(owner), "Acceptance")
  await card(owner, "What to check", "Payment").click()
  assert.equal(await selected(owner), "Payment")
  const place = column(owner, "Selected clause").getByRole("heading", { level: 4 })
  await owner.getByRole("button", { name: "Dark appearance", exact: true }).click()
  await owner.waitForFunction(element => getComputedStyle(element).color === "rgb(228, 236, 248)", await place.elementHandle())
  await capture(owner, "map-dark")
  await owner.getByRole("button", { name: "Dark appearance", exact: true }).click()

  // The filter narrows what a clause relies on. The clauses to check only change their order.
  const filter = map(owner).getByRole("group", { name: "Link type", exact: true })
  const pressed = async () => (await filter.locator("[aria-pressed=true]").allInnerTexts()).map(label => label.replace(/\s+/g, " ").trim())
  assert.deepEqual((await filter.getByRole("button").allInnerTexts()).map(label => label.replace(/\s+/g, " ").trim()),
    ["All links", "Cross-reference 1", "Definition 0", "Obligation dependency 1"])
  assert.deepEqual(await pressed(), ["All links"])
  await filter.getByRole("button", { name: /^Obligation dependency/ }).click()
  assert.deepEqual(await cards(owner, "Relies on"), [
    "Clause 2 | Scope | … within 30 days of acceptance for the work in Clause 2. | Obligation dependency"])
  await column(owner, "Relies on").getByText("1 link of another type is hidden.", { exact: true }).waitFor()
  await checkEdges(owner, 1)
  await list(owner).getByRole("button", { name: /Working days/ }).click()
  assert.deepEqual(await pressed(), ["Obligation dependency 0"])
  await column(owner, "What to check").getByText("Check 2 clauses after an edit.", { exact: true }).waitFor()
  await column(owner, "What to check").getByRole("heading", { name: "Links of other types", exact: true }).waitFor()
  assert.deepEqual(await cards(owner, "What to check"), [
    "Clause 4 | Acceptance | The client tests the work within five working days. | Definition", "Clause 5 | Payment | Via Acceptance",
  ])
  await capture(owner, "map-filter")
  await filter.getByRole("button", { name: /^Definition/ }).click()
  assert.equal(await column(owner, "What to check").getByRole("heading", { name: "Links of other types", exact: true }).count(), 0)
  await column(owner, "What to check").getByText("Check 2 clauses after an edit.", { exact: true }).waitFor()
  await filter.getByRole("button", { name: "All links", exact: true }).click()
  assert.equal(await column(owner, "What to check").getByRole("heading", { name: "Links of other types", exact: true }).count(), 0)

  // The arrow keys move through the list, which starts a chain anew.
  await list(owner).getByRole("button", { name: /Working days/ }).focus()
  await owner.keyboard.press("ArrowDown")
  await owner.keyboard.press("Enter")
  assert.equal(await selected(owner), "Acceptance")
  assert.equal(await map(owner).getByRole("button", { name: /^Back to “/ }).count(), 0)

  await button(map(owner), "Back to the text").click()
  await viewButton(owner, "Write").waitFor()
  assert.deepEqual(await position(), before)
  await owner.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
  assert.equal((await readContract(pool, scope)).revision, 2)

  const inspector = owner.getByRole("complementary", { name: "Reference inspector", exact: true })
  await button(inspector, "Show on link map").click()
  await button(map(owner), "Edit impact").click()
  await owner.waitForFunction(() => document.activeElement?.closest(".link-list") && document.activeElement.getAttribute("aria-current") === "true")
  assert.equal(await selected(owner), "Payment")
  assert(await owner.getByRole("button", { name: "Toggle inspector" }).isDisabled())
  const broken = list(owner).getByRole("button", { name: /Main agreement/ })
  await broken.getByRole("img", { name: "Has an unresolved link", exact: true }).waitFor()
  await broken.click()
  await map(owner).getByText("“the old schedule” leads to a removed clause.", { exact: true }).waitFor()
  await button(map(owner), "Open “Main agreement” in the text").click()
  await viewButton(owner, "Write").waitFor()
  await owner.locator(".outline-item[aria-current=location]").getByText("Main agreement", { exact: true }).waitFor()
  await canvas.getByText("These terms prevail over").waitFor()

  await owner.keyboard.press("Control+k")
  await owner.getByRole("searchbox").fill("link map")
  await owner.keyboard.press("Enter")
  await button(map(owner), "Edit impact").click()
  assert.equal(await selected(owner), "Main agreement")
  await list(owner).getByRole("button", { name: /Scope/ }).click()
  const latest = await readContract(pool, scope)
  const edited = structuredClone(latest.draft)
  edited.clauses[days].content = [paragraph(text("See "), link(scopeOfWork), text("."))]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: latest.revision, draft: edited })).status, "saved")
  await card(owner, "What to check", "Working days").waitFor()
  const order = async () => (await cards(owner, "What to check")).map(card => card.split(" | ")[1])
  assert.deepEqual(await order(), ["Working days", "Payment", "Acceptance"])
  await filter.getByRole("button", { name: /^Obligation dependency/ }).click()
  assert.deepEqual(await order(), ["Payment", "Working days", "Acceptance"])
  await checkEdges(owner, 2, 1)
  await column(owner, "What to check").getByText("Check 3 clauses after an edit.", { exact: true }).waitFor()
  await filter.getByRole("button", { name: "All links", exact: true }).click()

  // References between contracts show in both directions, first in their column. Losing them leaves the rest of the map.
  const annex = { ...scope, contractId: randomUUID() }
  assert(await createContract(pool, annex, "Rate card"))
  const [rates, reference, back] = [`clause-${randomUUID()}`, randomUUID(), randomUUID()]
  const variable = (id, wording) => ({ type: "textVariable", attrs: referenceVariable(id, wording) })
  assert.equal((await saveContract(pool, annex, { requestId: randomUUID(), base: 1, draft: { order: [rates],
    clauses: { [rates]: { type: "doc", attrs: { title: "Day rates" }, content: [paragraph(text("Rates apply to "), variable(back, "the agreed scope"), text("."))] } } } })).status, "saved")
  const linked = await readContract(pool, scope)
  const joined = structuredClone(linked.draft)
  joined.clauses[scopeOfWork].content = [paragraph(text("Work is charged under "), variable(reference, "the rate card"), text("."))]
  assert(await linkContractClause(pool, scope, { id: reference, projectId: annex.projectId, contractId: annex.contractId, clause: rates,
    revision: 2, relationship: "obligation", wording: "the rate card" }))
  assert(await linkContractClause(pool, annex, { id: back, projectId: scope.projectId, contractId: scope.contractId, clause: scopeOfWork,
    revision: linked.revision, relationship: "cross-reference", wording: "the agreed scope" }))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: linked.revision, draft: joined })).status, "saved")
  await card(owner, "Relies on", "Day rates").waitFor()
  assert.equal((await cards(owner, "What to check"))[0], "Rate card · clause 1 | Day rates | Rates apply to the agreed scope.")
  await card(owner, "Relies on", "Day rates").click()
  assert.equal(await map(owner).getByRole("link", { name: "Open “Day rates” in a new browser tab", exact: true }).getAttribute("href"),
    `${new URL(contract).pathname.replace(scope.contractId, annex.contractId)}?clause=${rates}`)
  await capture(owner, "map-contracts")
  await owner.route("**/map/data", route => route.abort())
  await owner.evaluate(() => window.dispatchEvent(new Event("focus")))
  await map(owner).getByText("Links with other contracts are unavailable. This map shows the current contract only.", { exact: true }).waitFor()
  await map(owner).getByText("Day rates", { exact: true }).waitFor({ state: "detached" })
  assert.equal(await selected(owner), "Scope")
  await owner.unroute("**/map/data")

  await owner.goto(`${workspace}/projects/${scope.projectId}/people`)
  const invitee = { email: "reader@example.test", name: "Synthetic Map Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  await chooseDocumentView(reader, "Link map")
  await map(reader).locator(".react-flow__node-clause").first().waitFor()
  assert(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await capture(reader, "graph-narrow")
  await button(map(reader), "Edit impact").click()
  await list(reader).getByRole("button", { name: /Payment/ }).click()
  await card(reader, "Relies on", "Acceptance").click()
  assert.equal(await selected(reader), "Acceptance")
  assert(await map(reader).locator(".link-view").evaluate(element => element.scrollTop === 0))
  assert(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  assert(await map(reader).locator(".link-view").evaluate(element => element.scrollWidth <= element.clientWidth))
  const tops = await Promise.all(["Selected clause", "Relies on", "What to check"].map(async name => (await column(reader, name).boundingBox()).y))
  assert(tops[0] < tops[1] && tops[1] < tops[2])
  await capture(reader, "map-narrow")
  await button(map(reader), "Open “Acceptance” in the text").click()
  await viewButton(reader, "Read").waitFor()
  await viewButton(reader).click()
  assert.equal(await viewMenu(reader).getByRole("menuitemradio", { name: "Write", exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
