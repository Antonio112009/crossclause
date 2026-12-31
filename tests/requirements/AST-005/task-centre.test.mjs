// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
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
