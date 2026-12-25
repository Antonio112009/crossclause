// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const text = value => ({ type: "text", text: value })
const ref = target => ({ type: "reference", attrs: { target } })
const paragraph = (...content) => ({ type: "paragraph", content })
const body = (...content) => ({ type: "doc", content })
const added = () => `clause-${randomUUID()}`
const fillers = Array.from({ length: 16 }, () => added())
const target = added()
const definition = "Business Day means a banking day in this synthetic contract."
const draft = {
  order: ["definitions", "services", "payment", ...fillers, target],
  clauses: {
    definitions: body(paragraph(text(definition))),
    services: body(paragraph(text("The parties describe the services in the project schedule."))),
    payment: body(paragraph(text("Payment falls due under "), ref(target), text(" and "), ref("definitions"), text("."))),
    ...Object.fromEntries(fillers.map((id, index) => [id, {
      ...body(paragraph(text("A different synthetic provision applies here."))), attrs: { title: `Provision ${index + 4}` },
    }])),
    [target]: {
      ...body(paragraph({ ...text("Acceptance timetable"), marks: [{ type: "bold" }] }),
        paragraph(text("Give notice by email."), { type: "hardBreak" }, text("Retain a copy.")),
        ...Array.from({ length: 42 }, (_, index) => paragraph(text(`Synthetic delivery record ${index + 1}.`))),
        paragraph(text("Wait for five "), ref("business-day"), text("s."))),
      attrs: { title: "Delivery timetable" },
    },
  },
}

const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage({ viewport: { width: 820, height: 850 }, hasTouch: true })
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  const button = (page, name) => page.getByRole("button", { name, exact: true })
  const inspector = page => page.getByRole("complementary", { name: "Reference inspector", exact: true })
  const observePosition = page => page.getByTestId("canvas").evaluate(element => {
    const { from, to } = element.querySelector(".tiptap").editor.state.selection
    return { from, to, scroll: element.scrollTop }
  })
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Reference inspector project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Reference inspector project", exact: true }).waitFor()
  const project = owner.url()
  await owner.goto(project + "/people")
  const invitee = { email: "reader@example.test", name: "Synthetic Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })

  await owner.goto(project)
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic reference agreement")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  await owner.goto(contract + "?clause=payment")
  const panel = inspector(owner)
  const originLink = button(owner.getByTestId("canvas"), "Clause 20")
  await originLink.scrollIntoViewIfNeeded()
  await originLink.focus()
  const originPosition = await observePosition(owner)
  const hint = owner.locator(".reference-hint")
  await hint.getByText("Delivery timetable", { exact: true }).waitFor()
  const bounds = await hint.boundingBox()
  assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 1440 && bounds.y + bounds.height <= 900)
  await owner.keyboard.press("Enter")
  await panel.getByRole("heading", { name: "Delivery timetable", exact: true }).waitFor()
  assert.equal(await originLink.getAttribute("data-inspecting"), "true")
  assert.equal(await panel.locator(".passage strong").innerText(), "Acceptance timetable")
  assert.equal(await panel.locator(".passage br").count(), 1)

  const nested = button(panel, "Business Day")
  await owner.waitForFunction(() => document.activeElement?.textContent === "Delivery timetable")
  const { top: panelTop, height, visibleHeight } = await nested.evaluate(link => {
    const pane = link.closest(".inspector")
    pane.scrollTop += link.getBoundingClientRect().top - pane.getBoundingClientRect().top - 100
    return { top: pane.scrollTop, height: pane.scrollHeight, visibleHeight: pane.clientHeight }
  })
  assert(panelTop > 0, `The ${height}px passage must scroll in a ${visibleHeight}px pane`)
  await nested.click()
  await panel.getByText(definition, { exact: true }).waitFor()
  await button(panel, "Back").click()
  await panel.getByRole("heading", { name: "Delivery timetable", exact: true }).waitFor()
  await owner.waitForFunction(top => Math.abs(document.querySelector(".inspector").scrollTop - top) <= 1, panelTop)
  await owner.keyboard.press("Escape")
  await owner.waitForFunction(id => document.activeElement?.getAttribute("data-reference") === id, target)
  assert.deepEqual(await observePosition(owner), originPosition)
  assert.equal(await originLink.getAttribute("data-inspecting"), null)
  await originLink.hover()
  await hint.getByText("Delivery timetable", { exact: true }).waitFor()
  await originLink.click()
  await panel.getByRole("heading", { name: "Delivery timetable", exact: true }).waitFor()
  const nextLink = button(owner.getByTestId("canvas"), "Clause 1")
  await nextLink.click()
  await panel.getByText(definition, { exact: true }).waitFor()
  await button(panel, "Back").click()
  await panel.getByRole("heading", { name: "Fees and payment", exact: true }).waitFor()
  assert.equal(await button(panel, "Back").count(), 0)
  await nextLink.click()
  await panel.getByText(definition, { exact: true }).waitFor()
  assert.equal(await originLink.getAttribute("data-inspecting"), null)
  await owner.keyboard.press("Escape")
  await owner.waitForFunction(() => document.activeElement?.getAttribute("data-reference") === "definitions")
  await owner.emulateMedia({ media: "print" })
  await panel.waitFor({ state: "hidden" })
  await hint.waitFor({ state: "hidden" })
  await originLink.waitFor()
  await owner.emulateMedia({ media: "screen" })

  await reader.goto(contract + "?clause=payment")
  await button(reader.getByTestId("canvas"), "Clause 20").tap()
  const overlay = inspector(reader)
  await overlay.getByRole("heading", { name: "Delivery timetable", exact: true }).waitFor()
  assert.equal(await overlay.evaluate(element => getComputedStyle(element).position), "absolute")
  await button(overlay, "Business Day").tap()
  await overlay.getByText(definition, { exact: true }).waitFor()
  await owner.goto(project + "/people")
  await button(owner, "Remove access for Synthetic Reader").click()
  await reader.getByRole("heading", { name: "Draft unavailable", exact: true }).waitFor()
  assert.equal(await reader.getByText(definition, { exact: true }).count(), 0)
  assert.equal((await reader.request.get(contract)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
