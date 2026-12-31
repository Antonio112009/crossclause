// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readTaskCentre } from "../../../src/server/task-centre.ts"
import { listWorkspaceNotifications, setWorkspaceNotificationRead } from "../../../src/server/workspace-notifications.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { agreement, journal, summary } from "../REV-004/agreement-review-fixture.mjs"

const origin = process.env.CROSSCLAUSE_URL
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const calls = () => existsSync(journal) ? readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line)) : []
const browser = await chromium.launch()

async function until(description, ready) {
  const deadline = Date.now() + 12_000
  while (!await ready()) {
    if (Date.now() >= deadline) assert.fail(description)
    await delay(100)
  }
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const external = []
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: workspace.split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Exhibition"))
  assert(await createContract(pool, scope, "Gallery agreement"))
  const order = agreement.map(() => "clause-" + randomUUID())
  async function save(base, wording) {
    const clauses = Object.fromEntries(wording.map(({ heading, text }, i) => [order[i], {
      type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    }]))
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft: { order, clauses } })).status, "saved")
  }
  await save(1, agreement)
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))

  const contract = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "#chat"
  await page.goto(contract)
  const goal = "Review the agreement"
  await page.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(goal)
  await page.locator("[data-plan-open]").click()
  for (const kind of ["integrity", "scenarios"]) await page.locator('[data-plan-step="' + kind + '"]').uncheck()
  await page.locator("[data-plan-preview]").click()
  const ceiling = Number(await page.locator("[data-plan-total]").getAttribute("data-pence"))
  assert(ceiling > 0)
  const control = name => page.locator("[data-schedule-" + name + "]")
  await control("open").click()
  assert.equal(await control("permission").inputValue(), "always")
  const original = await control("quote").locator("pre").last().textContent()
  assert.deepEqual(JSON.parse(original).agreement, agreement)
  await control("quiet").selectOption("0")
  await control("frequency").selectOption("daily")
  await control("time").fill(new Date(Date.now() + 3_600_000).toISOString().slice(11, 16))
  await control("run").fill((ceiling / 100).toFixed(2))
  await control("monthly").fill((2 * ceiling / 100).toFixed(2))
  await control("permission").selectOption("above")
  await control("threshold").fill(((ceiling + 1) / 100).toFixed(2))
  await control("consent").check()
  assert(await control("save").isDisabled())
  await control("threshold").fill("0.00")
  assert(!await control("consent").isChecked())
  await control("consent").check()
  assert(await control("save").isEnabled())
  await control("permission").selectOption("always")
  assert(!await control("consent").isChecked())
  assert(await control("save").isDisabled())
  await control("consent").check()
  await control("save").click()
  const href = new URL(await control("saved").getAttribute("href"), origin)
  const id = href.searchParams.get("schedule")
  assert.match(id, /^[a-f0-9-]{36}$/)
  assert.equal(href.href, workspace + "/tasks?schedule=" + id)
  const decisions = () => listWorkspaceNotifications(pool, scope, { type: "schedule-approval", priority: "attention" })
  assert.deepEqual((await decisions()).notifications, [])

  // Move only the due time in the disposable database. Let the web worker
  // create the decision with no page open, then follow the real inbox link.
  async function occurrence(revision, previous) {
    await page.goto("about:blank")
    assert.equal((await admin.query(`
      UPDATE crossclause.agent_schedule SET next_run = clock_timestamp() - interval '1 second'
      WHERE schedule_id = $1 AND next_run > clock_timestamp() AND pending_id IS NULL
    `, [id])).rowCount, 1)
    await until("No scheduled approval for revision " + revision, async () => (await decisions()).unread === 1)
    const [notice] = (await decisions()).notifications
    assert.equal(notice.subjectId, id)
    assert.deepEqual(notice.schedule, { revision, reason: "permission" })
    assert(!JSON.stringify(notice).includes(goal))
    if (previous) {
      assert.notEqual(notice.eventId, previous.eventId)
      assert.equal(await setWorkspaceNotificationRead(pool, scope, previous, true), false)
    }
    await page.goto(contract)
    assert.equal(await page.locator("[data-agent-alerts] [aria-hidden]").innerText(), "1")
    await page.goto(workspace + "/notifications?type=schedule-approval&priority=attention")
    await page.getByRole("button", { name: previous ? "Mark all read" : "Mark read", exact: true }).click()
    await page.getByRole("status").filter({ hasText: /^0 unread$/ }).waitFor()
    await page.getByRole("link", { name: "Review scheduled check", exact: true }).click()
    await page.waitForURL(href.href)
    await page.locator('[data-schedule-id="' + id + '"][data-schedule-enabled=true]').waitFor()
    await control("preview").click()
    await control("approve").waitFor()
    const quote = control("quote")
    assert((await quote.textContent()).includes("£" + (ceiling / 100).toFixed(2)))
    const input = await quote.locator("pre").last().textContent()
    assert.equal(JSON.parse(input).question, goal)
    assert.equal((await readTaskCentre(pool, scope)).jobs?.length ?? 0, 0)
    assert.deepEqual(calls(), [])
    return { notice, input }
  }
  const first = await occurrence(2)
  assert.equal(first.input, original)
  await control("skip").click()
  await page.locator('[data-schedule-outcome="skipped"]').waitFor()
  assert.deepEqual((await decisions()).notifications, [])
  const revised = agreement.map(item => ({ ...item, text: item.text.replace("7 days", "8 days") }))
  await save(2, revised)
  const second = await occurrence(3, first.notice)
  assert.deepEqual(JSON.parse(second.input).agreement, revised)
  await control("approve").click()
  await control("job").click()
  await page.waitForURL(/\/tasks\?job=[a-f0-9-]{36}$/)
  const jobId = new URL(page.url()).searchParams.get("job")
  await page.locator('[data-job-id="' + jobId + '"][data-job-state="completed"]').waitFor()
  assert.deepEqual((await decisions()).notifications, [])
  await page.goto(href.href)
  await control("disable").click()
  const disabled = page.locator('[data-schedule-id="' + id + '"][data-schedule-enabled=false]')
  await disabled.waitFor()
  await page.reload()
  await disabled.waitFor()
  const { jobs, turns } = await readTaskCentre(pool, scope)
  assert.equal(jobs.length, 1)
  assert.equal(turns.length, 1)
  assert.equal(turns[0].plan.id, jobId)
  assert.equal(turns[0].plan.revision, 3)
  assert.equal(turns[0].answer, summary)
  const usage = await readAiPolicy(pool, scope)
  assert(usage.spentPence > 0 && usage.spentPence <= ceiling)
  assert.equal(usage.spentPence, turns[0].usage.pence)
  assert.equal(usage.reservedPence, 0)
  assert.deepEqual(calls().map(call => call.payload.input), [second.input])
  assert.equal((await readContract(pool, scope)).revision, 3)
  assert.deepEqual(external, [])
} finally {
  await Promise.all([browser.close(), pool.end(), admin.end()])
}
