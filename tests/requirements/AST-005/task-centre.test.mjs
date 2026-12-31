// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { signInLocation, workspaceContinuation } from "../../../src/lib/contract-links.ts"
import { taskSnapshot } from "../../../src/lib/task-centre.ts"

const document = { projectId: "p", project: "Exhibition", contractId: "c", contract: "Gallery", head: 2 }
const session = { ...document, revision: 2, conversation: "s", session: "Payment terms" }
const createdAt = "2026-01-01T10:00:00.000Z"
const turn = (id, data) => ({
  ...session, id, createdAt, question: "Please check the gallery agreement", answer: "Result " + id,
  review: null, plan: null, research: false, usage: null, edits: null, ...data,
})
const charge = (id, pence, simulation) => ({
  ...document, id, createdAt, pence, simulation, model: "model", provider: "provider", purpose: "review", maxPence: 100,
})
const finding = (status, appliedRevision) => ({
  id: "finding", title: "Different amounts", question: "", evidence: [{ clause: "payments" }],
  edits: [{ clause: "payments", status, appliedRevision, label: "2. Payment", original: "14 days", replacement: "21 days" }],
})
const repair = item => turn("repair", { head: 3, review: { task: { kind: "repair" }, findings: [item] } })

test("AST-005 authorisation can return to a private task link with only a valid job ID", () => {
  const id = "a780ab2c-9876-1234-bcde-1234967805ef"
  const tasks = "/workspace/" + id + "/tasks"
  const link = tasks + "?job=" + id
  assert.equal(workspaceContinuation(tasks), tasks)
  for (const page of ["sign-in", "sign-in/second-factor"]) {
    const next = new URL(signInLocation(page, link), "https://example.test").searchParams.get("next")
    assert.equal(workspaceContinuation(next), link)
  }
  for (const invalid of [tasks + "?job=x", link + "&job=" + id, link + "#other", link + "&next=/workspace",
    "https://example.test" + link, "//example.test" + link, [link, link]]) {
    assert.equal(workspaceContinuation(invalid), undefined)
  }
})

test("AST-005 a revised plan retains past work, charges once per call and separates the remaining estimate", () => {
  const before = turn("scan", { plan: { id: "p1", steps: ["integrity", "review"], stepIndex: 0, revision: 2 } })
  const after = turn("case", { plan: { id: "p2", after: "scan", stepIndex: 0, steps: ["simulation", "attack"],
    chargedPence: 10, next: "more", remainderPence: 75, revision: 2 } })
  const calls = [charge("one", 3, "case"), charge("two", 7, "case")]
  const cases = [{ ...session, id: "case", issue: "Late invoice", assessment: "Check acceptance" }]
  const data = taskSnapshot({ turns: [before, after], calls, cases })
  assert.equal(data.tasks.length, 1)
  const [task] = data.tasks
  assert.equal(task.status, "unfinished")
  assert.deepEqual(task.steps.map(step => step.kind), ["integrity", "simulation"])
  assert.deepEqual(task.remaining, ["attack"])
  assert.equal(task.forecast, 75)
  assert.equal(task.target, "case")
  assert.deepEqual([task.pence, data.pence, data.held], [10, 10, 0])
  const active = taskSnapshot({ turns: [before, after], calls: [...calls, charge("more", null)], cases })
  assert.equal(active.tasks.length, 1)
  assert.deepEqual([active.tasks[0].status, active.tasks[0].held, active.tasks[0].forecast], ["reserved", 100, undefined])
  const disconnected = taskSnapshot({ turns: [before, { ...after, conversation: "elsewhere" }], calls: [] })
  assert.equal(disconnected.tasks.length, 2)
})

test("AST-005 a missing recheck is not a successful task, a separately paid retry links back to the same decision", () => {
  const source = repair(finding("accepted", 3))
  const calls = [charge("repair", 4), charge("finding", null)]
  const pending = taskSnapshot({ turns: [source], calls })
  assert.deepEqual([pending.tasks.length, pending.tasks[0].status, pending.pence, pending.held], [1, "reserved", 4, 100])
  calls[1].pence = 2
  const interrupted = taskSnapshot({ turns: [source], calls })
  assert.equal(interrupted.tasks[0].status, "unfinished")
  assert.equal(interrupted.tasks[0].target, source.id)
  const retry = turn("retry", { head: 3, revision: 3, review: {
    task: { kind: "recheck", turn: source.id, finding: "finding", revision: 2 }, findings: [],
  } })
  const result = taskSnapshot({ turns: [source, retry], calls: [...calls, charge("retry", 3)] })
  assert.equal(result.tasks.length, 1)
  assert.deepEqual([result.tasks[0].status, result.tasks[0].target, result.tasks[0].pence], ["completed", "retry", 9])
  assert.equal(result.pence, 9)
  assert.equal(result.held, 0)
})

test("AST-005 prioritise actionable decisions and keep obsolete or declined suggestions out of the queue", () => {
  const stale = repair(finding("pending"))
  const rejected = turn("decline", { edits: [{ status: "rejected" }] })
  const decision = turn("check", { review: { findings: [finding("pending")] } })
  const input = turn("ask", { review: { task: { kind: "repair" },
    findings: [{ id: "q", question: "Which amount was agreed?", edits: [] }] } })
  const result = taskSnapshot({ turns: [stale, rejected, decision, input], calls: [] })
  assert.deepEqual(result.tasks.map(t => t.status), ["decision", "decision", "completed", "historical"])
  assert.equal(result.tasks.find(t => t.target === "check").pending, 1)
  assert.equal(result.tasks.find(t => t.target === "ask").steps[0].needsInput, true)
  assert.equal(result.tasks.at(-1).steps[0].outdated, 1)
  assert.equal(result.tasks.at(-1).steps[0].preview, undefined)
  assert.deepEqual(result.tasks.find(t => t.target === "check").steps[0].preview,
    [{ clause: "2. Payment", before: "14 days", after: "21 days" }])
  assert.equal(result.tasks[2].steps[0].rejected, 1)
})

test("AST-005 unlinked reservations, withheld results and inaccessible case mappings never imply a completed task", () => {
  const calls = [charge("open", null), charge("denied", 6), charge("free", 0)]
  const data = taskSnapshot({ turns: [], calls })
  assert.deepEqual([data.pence, data.held], [6, 100])
  assert.deepEqual(data.tasks.map(t => t.status), ["reserved", "receipt", "receipt"])
  assert(data.tasks.every(t => !t.target && !t.conversation))
  const other = turn("denied", { projectId: "other" })
  const otherResult = taskSnapshot({ turns: [other], calls })
  assert.equal(otherResult.tasks.length, 4)
  assert.equal(otherResult.tasks.find(t => t.projectId === "other").pence, 0)
})

const job = overrides => ({
  ...session, id: "job", kind: "plan", steps: ["review", "attack"], requestIds: ["one", "two"], done: 0,
  state: "queued", reason: null, maxPence: 200, updatedAt: createdAt, expiresAt: "2026-01-01T10:05:00.000Z",
  approval: "must-not-appear", ...overrides,
})

test("AST-005 a background plan and its receipts become one timeline across pause, resume and cancellation", () => {
  const snapshot = (data, turns = [], calls = []) => {
    const result = taskSnapshot({ turns, calls, jobs: [job(data)] })
    assert.equal(result.tasks.length, 1)
    assert.doesNotMatch(JSON.stringify(result), /must-not-appear|requestIds/)
    const [task] = result.tasks
    assert.equal(task.jobs[0].id, "job")
    assert.deepEqual([task.pence, task.held], [result.pence, result.held])
    return task
  }
  const queued = snapshot()
  assert.deepEqual([queued.status, queued.jobs[0].done, queued.jobs[0].total, queued.steps.length], ["queued", 0, 2, 0])
  const running = snapshot({ state: "pausing" }, [], [charge("one", null)])
  assert.deepEqual([running.status, running.openCalls, running.held, running.target], ["pausing", 1, 100, undefined])
  const plan = { id: "job", steps: ["review", "attack"], stepIndex: 0, next: "two", remainderPence: 100, revision: 2 }
  const first = turn("one", { plan })
  const paused = snapshot({ state: "paused", done: 1 }, [first], [charge("one", 7)])
  assert.deepEqual([paused.status, paused.jobs[0].done, paused.target, paused.forecast], ["paused", 1, "one", 100])
  const question = { id: "q", edits: [], question: "Is VAT included?" }
  const decision = snapshot({ state: "paused", done: 1 }, [{ ...first, review: { findings: [question] } }])
  assert.deepEqual([decision.status, decision.jobs[0].state, decision.steps[0].clarification], ["decision", "paused", question.question])
  const resumed = snapshot({ state: "running", done: 1 }, [first], [charge("one", 7), charge("two", null)])
  assert.deepEqual([resumed.status, resumed.pence, resumed.held, resumed.forecast], ["running", 7, 100, undefined])
  const cancelled = snapshot({ state: "cancelled", done: 1 }, [first], [charge("one", 7)])
  assert.deepEqual([cancelled.status, cancelled.target, cancelled.forecast], ["cancelled", "one", undefined])
  const second = turn("two", { plan: { ...plan, stepIndex: 1, next: "three" } })
  const completed = snapshot({ state: "completed", done: 2 }, [first, second], [charge("one", 7), charge("two", 8)])
  assert.deepEqual([completed.status, completed.steps.length, completed.target, completed.pence], ["completed", 2, "two", 15])
  const failed = snapshot({ state: "stopped", reason: "interrupted" }, [], [charge("one", 7)])
  assert.deepEqual([failed.status, failed.jobs[0].reason, failed.pence, failed.target], ["stopped", "interrupted", 7, undefined])
})

test("AST-005 a background decision stays actionable until resolved and a recheck preserves both notification links", () => {
  const original = job({ id: "repair", state: "completed", done: 1, steps: [], kind: "repair", requestIds: ["repair"] })
  const offered = turn("repair", { review: { task: { kind: "repair" }, findings: [finding("pending")] } })
  const decision = taskSnapshot({ turns: [offered], calls: [charge("repair", 5)], jobs: [original] })
  assert.equal(decision.tasks.length, 1)
  assert.deepEqual([decision.tasks[0].status, decision.tasks[0].target], ["decision", "repair"])
  const recheck = turn("retry", { head: 3, revision: 3, review: {
    task: { kind: "recheck", turn: "repair", finding: "finding", revision: 2 }, findings: [],
  } })
  const result = taskSnapshot({
    turns: [repair(finding("accepted", 3)), recheck], calls: [charge("repair", 5), charge("retry", 3)],
    jobs: [original, { ...original, revision: 3, id: "retry", kind: "recheck", requestIds: ["retry"] }],
  })
  assert.equal(result.tasks.length, 1)
  assert.deepEqual(result.tasks[0].jobs.map(item => item.id), ["repair", "retry"])
  assert.deepEqual([result.tasks[0].status, result.tasks[0].target, result.tasks[0].pence], ["completed", "retry", 8])
})

test("AST-005 a continuation reservation appears once and shared next IDs cannot attach a cancelled quotation to another plan", () => {
  const first = turn("scan", { successor: "job", plan: { id: "prior", steps: ["integrity"], stepIndex: 0, next: "one", revision: 2 } })
  const running = taskSnapshot({ turns: [first], calls: [charge("one", null)], jobs: [job({ state: "running" })] })
  assert.deepEqual(running.tasks.map(t => t.held), [100, 0])
  const competing = taskSnapshot({ turns: [first], calls: [charge("one", null)],
    jobs: [job({ id: "declined", state: "cancelled" }), job({ state: "running" })] })
  assert.deepEqual(competing.tasks.map(t => [t.status, t.held]), [["running", 100], ["completed", 0], ["cancelled", 0]])
  const next = turn("one", { plan: { id: "other", after: "scan", steps: ["attack"], stepIndex: 0, revision: 2 } })
  const result = taskSnapshot({ turns: [{ ...first, successor: "other" }, next], calls: [charge("one", 10)],
    jobs: [job({ state: "cancelled" })] })
  assert.deepEqual(result.tasks.map(t => [t.status, t.pence, t.jobs?.[0].id]), [
    ["completed", 10, undefined], ["cancelled", 0, "job"],
  ])
})
