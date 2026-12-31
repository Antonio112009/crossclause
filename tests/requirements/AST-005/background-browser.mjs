// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listWorkspaceNotifications, setWorkspaceNotificationRead } from "../../../src/server/workspace-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, journal } from "../REV-004/agreement-review-fixture.mjs"
import { gate } from "./background-fixture.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const release = n => writeFileSync(gate(n), "")
const external = []
let browser
async function launch(storageState) {
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block", storageState })
  context.setDefaultTimeout(12_000)
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  return context.newPage()
}

async function until(description, ready) {
  const deadline = Date.now() + 12_000
  while (!await ready()) {
    if (Date.now() >= deadline) assert.fail(description)
    await delay(100)
  }
}

try {
  const editor = await launch()
  await enrolFirstSession(editor, { origin, email: "owner@example.test", password })
  await editor.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await editor.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = editor.url()
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Exhibition"))
  assert(await createContract(pool, scope, "Gallery agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, i) => [order[i], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat"
  const ask = page => page.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const messages = async () => (await openDocumentConversations(pool, scope)).flatMap(chat => chat.messages.filter(m => m.usage))
  async function submit(pane, n) {
    const start = pane.locator("[data-background-start]")
    await start.waitFor()
    assert.equal(calls().length, n - 1)
    await start.click()
    const link = new URL(await pane.page().locator("[data-background-link]").getAttribute("href"), origin)
    const id = link.searchParams.get("job")
    assert.match(id, /^[a-f0-9-]{36}$/)
    assert.equal(link.href, workspace + "/tasks?job=" + id)
    await until("Server did not start the approved call " + n, () => calls().length === n)
    return { id, href: link.href }
  }

  await editor.goto(contract)
  const goal = "Fix conflicting deadlines. Final invoices are payable within 14 days of receipt."
  await ask(editor).fill(goal)
  await editor.getByRole("button", { name: "Resolve conflicts", exact: true }).click()
  const repair = editor.locator("[data-agent-task]")
  await repair.locator("[data-task-price]").click()
  const job = await submit(repair, 1)
  const session = await editor.context().storageState()
  await browser.close()
  assert.equal((await messages()).length, 0)
  release(1)

  // Observe the notification before starting another browser. Reading the
  // centre or returning to chat cannot be what finishes this task.
  const decisions = actor => listWorkspaceNotifications(pool, actor, { type: "agent-decision", priority: "attention" })
  await until("No decision after browser closure", async () => (await decisions(scope)).unread === 1)
  const [notice] = (await decisions(scope)).notifications
  assert.equal(notice.eventId, job.id)
  assert.equal(notice.source, "agent")
  assert(!JSON.stringify(notice).includes(goal))
  const [answer] = await messages()
  assert.equal(answer.turnId, job.id)
  assert.equal(answer.review.findings[0].edits.length, 2)
  const email = "colleague@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, { name: "Colleague", email, password }))
  const colleague = { ...scope, actorId: (await listProjectAccess(pool, scope)).find(member => member.email === email).id }
  assert.deepEqual((await decisions(colleague)).notifications, [])
  assert.equal(await setWorkspaceNotificationRead(pool, colleague, notice, true), false)

  const page = await launch(session)
  await page.goto(contract)
  assert.equal(await page.locator("[data-agent-alerts] [aria-hidden]").innerText(), "1")
  await page.goto(workspace + "/notifications?type=agent-decision&priority=attention")
  const unread = count => page.getByRole("status").filter({ hasText: new RegExp("^" + count + " unread$") }).waitFor()
  await unread(1)
  for (const [name, count] of [["Mark read", 0], ["Mark unread", 1], ["Mark all read", 0]]) {
    await page.getByRole("button", { name, exact: true }).click()
    await unread(count)
  }
  await page.getByRole("link", { name: "Open agent task", exact: true }).click()
  await page.waitForURL(job.href)
  const row = page.locator('[data-centre-row="decision"]')
  const [privateChat] = await Promise.all([page.context().waitForEvent("page"), row.locator("[data-centre-open]").click()])
  await privateChat.locator('[data-task-selected="' + answer.turnId + '"]').waitFor()
  await privateChat.locator("[data-task-inspect]").waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)
  await privateChat.close()
  await page.bringToFront()

  async function plan(n, action) {
    await page.goto(contract)
    await ask(page).fill("Review the agreement and attack my contract")
    await page.locator("[data-plan-open]").click()
    const pane = page.locator("[data-review-plan]")
    for (const kind of ["integrity", "scenarios"]) await pane.locator('[data-plan-step="' + kind + '"]').uncheck()
    await pane.locator("[data-plan-preview]").click()
    await pane.locator("[data-plan-pause]").uncheck()
    const submitted = await submit(pane, n)
    await page.goto(submitted.href)
    const state = value => page.locator('[data-job-id="' + submitted.id + '"][data-job-state="' + value + '"]').waitFor()
    const control = value => page.locator('[data-background-action="' + value + '"]').click()
    await state("running")
    await control(action)
    await state(action === "pause" ? "pausing" : "cancelling")
    release(n)
    await state(action === "pause" ? "paused" : "cancelled")
    const evidence = async () => (await messages()).filter(m => m.plan?.id === submitted.id).map(m => m.plan.stepIndex)
    assert.deepEqual(await evidence(), [0])
    assert.equal(calls().length, n)
    if (action === "pause") {
      await control("resume")
      await until("No second call after resumption", () => calls().length === n + 1)
      release(n + 1)
      await state("completed")
      assert.deepEqual(await evidence(), [0, 1])
    }
  }

  await plan(2, "pause")
  await plan(4, "cancel")
  assert.deepEqual(calls().map(({ payload }) => Boolean(JSON.parse(payload.input).attack)), [false, false, true, false])
  const usage = await readAiPolicy(pool, scope)
  assert.equal(usage.reservedPence, 0)
  assert.equal(usage.spentPence, (await messages()).reduce((sum, message) => sum + message.usage.pence, 0))
  assert.equal(await page.locator("[data-centre-row]").count(), 3)
  assert((await page.locator("[data-centre-charged]").innerText()).includes("£" + (usage.spentPence / 100).toFixed(2)))
  assert.equal((await readContract(pool, scope)).revision, 2)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser?.close(), pool.end()])
}
