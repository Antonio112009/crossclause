// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { setTimeout as wait } from "node:timers/promises"
import { chromium } from "playwright"
import { enrolFirstSession } from "../browser/first-session.mjs"
import { fixtureId, newMetric, summarise } from "./workspace-metrics.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const duration = Number(process.env.CROSSCLAUSE_BENCHMARK_SECONDS)
const warmup = Number(process.env.CROSSCLAUSE_BENCHMARK_WARMUP)
const contracts = Number(process.env.CROSSCLAUSE_BENCHMARK_CONTRACTS)
const [runtime, ...compose] = process.argv.slice(2)
const workspace = `/workspace/${fixtureId("organisation")}`
const editors = 10
const actionTimeout = 12_000
const button = (page, name) => page.getByRole("button", { name, exact: true })
const isSaved = page => page.getByRole("status").filter({ hasText: /^Saved/ }).locator("time.saved-at")
const runRows = page => page.locator('[id^="check-run-"]')

async function actionTiming(page, pathname, perform) {
  const [request] = await Promise.all([
    page.waitForEvent("requestfinished", { timeout: actionTimeout, predicate: candidate =>
      candidate.method() === "POST" && candidate.headers()["next-action"] && new URL(candidate.url()).pathname === pathname }),
    perform(),
  ])
  const response = await request.response()
  assert(response?.ok(), `The production action returned HTTP ${response?.status() ?? "unavailable"}`)
  const { requestStart, responseEnd } = request.timing()
  assert(requestStart >= 0 && responseEnd >= requestStart, "Chromium did not return valid HTTP timing")
  return responseEnd - requestStart
}

async function record(metric, operation) {
  try {
    metric.durations.push(await operation())
  } catch (error) {
    if (metric.errors === 0) console.error(error.message)
    metric.errors++
  }
}

function reviewCounts() {
  const query = `SELECT count(*) FILTER (WHERE status = 'completed' AND revision = 1
    AND result->>'checkedClauses' = '100'), count(*) FILTER (WHERE status IN ('queued', 'running'))
    FROM crossclause.integrity_run WHERE organisation_id = '${fixtureId("organisation")}'`
  return execFileSync(runtime, [...compose, "exec", "-T", "db", "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres",
    "-d", "crossclause", "-c", query], { encoding: "utf8", timeout: actionTimeout }).trim().split("|").map(Number)
}

const browser = await chromium.launch()
try {
  const workers = []
  for (let number = 1; number <= editors; number++) {
    // The enrolment endpoint allows three requests per ten seconds from the fixture's loopback address.
    if (number > 1 && (number - 1) % 3 === 0) await wait(10_100)
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    const editor = await context.newPage()
    const search = await context.newPage()
    const checks = await context.newPage()
    for (const page of [editor, search, checks]) page.setDefaultTimeout(actionTimeout)
    const projectId = fixtureId(`project-${number}`)
    const contract = `${workspace}/projects/${projectId}/contracts/${fixtureId(`contract-${number}`)}`
    try {
      await enrolFirstSession(editor, { origin, email: `editor-${number}@example.test`, password })
    } catch (error) {
      throw Error(`Synthetic editor ${number} could not enrol a second factor.`, { cause: error })
    }
    const snapshot = fixtureId(`snapshot-${number}`)
    await Promise.all([
      editor.goto(origin + contract), search.goto(origin + workspace + "/search"),
      checks.goto(`${origin}${contract}/checks?snapshot=${snapshot}`),
    ])
    const paragraph = editor.getByTestId("canvas").locator(".clause-body p").first()
    await paragraph.waitFor()
    await isSaved(editor).waitFor()
    await button(search, "Search").waitFor()
    await button(checks, "Queue selected checks").waitFor()
    workers.push({ number, editor, search, checks, contract, projectId, paragraph, saves: 0, queued: 0, lastText: "" })
  }

  async function phase(seconds) {
    const metrics = { search: newMetric(), save: newMetric(), queue: newMetric() }
    const until = performance.now() + seconds * 1000
    await Promise.all(workers.map(async worker => {
      let iteration = 0
      while (performance.now() < until) {
        const wide = iteration++ % 2 === 0
        await record(metrics.search, async () => {
          const term = wide ? "sycamore schedule" : "handover date"
          await worker.search.getByLabel("Project", { exact: true }).selectOption(wide ? "" : worker.projectId)
          await worker.search.getByLabel("Words or quoted phrase", { exact: true }).fill(`"${term}"`)
          const time = await actionTiming(worker.search, workspace + "/search", () => button(worker.search, "Search").click())
          const matches = worker.search.getByRole("region", { name: "Clauses", exact: true })
          const links = matches.locator(wide ? "a" : `a[href^="${workspace}/projects/${worker.projectId}/"]`)
          await links.filter({ hasText: new RegExp(term, "i") }).first().waitFor()
          if (!wide) assert.equal(await matches.locator("a").count(), await links.count(), "A different project appeared in a scoped search")
          return time
        })
        await record(metrics.save, async () => {
          const text = `Fictional editor ${worker.number} save ${worker.saves + 1}`
          const previousSave = await isSaved(worker.editor).getAttribute("datetime")
          await worker.paragraph.click()
          await worker.paragraph.evaluate(element => {
            const selection = window.getSelection()
            const range = document.createRange()
            range.selectNodeContents(element)
            selection.removeAllRanges()
            selection.addRange(range)
          })
          const time = await actionTiming(worker.editor, worker.contract, () => worker.editor.keyboard.insertText(text))
          await isSaved(worker.editor).waitFor()
          assert.notEqual(await isSaved(worker.editor).getAttribute("datetime"), previousSave)
          assert.equal(await worker.paragraph.innerText(), text)
          worker.saves++
          worker.lastText = text
          return time
        })
        if (iteration % 10 === 1) {
          await record(metrics.queue, async () => {
            const previous = await runRows(worker.checks).evaluateAll(rows => rows[0]?.id ?? "")
            const time = await actionTiming(worker.checks, worker.contract + "/checks", () => button(worker.checks, "Queue selected checks").click())
            await worker.checks.waitForFunction(id => {
              const newest = document.querySelector('[id^="check-run-"]')
              return newest && newest.id !== id && newest.textContent.includes("Revision 1 · Rules version")
            }, previous)
            worker.queued++
            return time
          })
        }
      }
    }))
    return metrics
  }

  const startup = await phase(warmup)
  const start = performance.now()
  const measured = await phase(duration)
  const measuredSeconds = Math.round((performance.now() - start) / 100) / 10
  const persisted = await Promise.all(workers.map(async worker => {
    if (worker.saves === 0) return false
    const history = await worker.editor.goto(origin + worker.contract + "/versions")
    if (!history?.ok()) return false
    const revisions = worker.editor.getByRole("region", { name: "Version history", exact: true })
    const current = await revisions.getByText(`Revision ${worker.saves + 1} · Current`, { exact: true }).isVisible()
    await worker.editor.goto(origin + worker.contract + `?revision=${worker.saves + 1}`)
    return current && await worker.paragraph.innerText() === worker.lastText
  }))
  const expected = workers.reduce((total, worker) => total + worker.queued, 0)
  const stop = performance.now() + 20_000
  let outcomes = reviewCounts()
  while (outcomes[1] > 0 && performance.now() < stop) {
    await wait(250)
    outcomes = reviewCounts()
  }
  const [completed, pending] = outcomes
  const report = {
    scope: duration === 900 && contracts === 1000 && warmup >= 30 ? "browser HTTPS workload" : "HTTPS smoke run",
    http: true, reviewQueue: true, timing: "Chromium request start to response end", clauses: contracts * 100, editors,
    warmupSeconds: warmup, measuredSeconds, search: summarise(measured.search, 1000), save: summarise(measured.save, 500),
    queue: summarise(measured.queue, 2000), reviewOutcomes: { expected, completed, pending },
    warmupErrors: Object.values(startup).reduce((total, metric) => total + metric.errors, 0),
    persistedDrafts: persisted.filter(Boolean).length,
  }
  console.log(JSON.stringify(report, null, 2))
  const operations = [report.search, report.save, report.queue]
  const missedTarget = report.scope === "browser HTTPS workload" && operations.some(metric => metric.p95Ms > metric.targetMs)
  if (operations.some(metric => !metric.samples || metric.errors) || report.warmupErrors || missedTarget ||
    report.persistedDrafts !== editors || completed !== expected || pending) process.exitCode = 1
} finally {
  await browser.close()
}
