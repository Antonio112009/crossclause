// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { signInLocation, workspaceContinuation } from "../../../src/lib/contract-links.ts"
import { playbookRows, summarisePlaybook } from "../../../src/lib/playbook-dashboard.ts"

test("AST-001 company playbook links survive sign-in with only one private book identifier", () => {
  const path = "/workspace/" + randomUUID() + "/playbooks"
  const selected = path + "?book=" + randomUUID()
  const review = selected + "&project=" + randomUUID() + "&agreement=" + randomUUID()
  for (const page of ["sign-in", "sign-in/second-factor"]) {
    for (const dest of [path, selected, review]) {
      const next = new URL(signInLocation(page, dest), "https://example.test").searchParams.get("next")
      assert.equal(workspaceContinuation(next), dest)
    }
  }
  for (const other of ["https://example.test" + selected, path + "?book=x", selected + "#chat",
    selected + "&book=" + randomUUID(), selected + "&project=" + randomUUID(), review + "&next=other"]) {
    assert.equal(workspaceContinuation(other), undefined)
  }
})

test("AST-001 weaker protection requires distinct revisions of the same scoped playbook and current evidence", () => {
  const book = { id: randomUUID(), version: 2, clientId: randomUUID() }
  const row = { projectId: randomUUID(), contractId: randomUUID(), revision: 3, clientIds: [book.clientId] }
  const findings = [
    { criterion: 1, verdict: "unclear", severity: "medium" },
    { criterion: 2, verdict: "missing", severity: "high" },
    { criterion: 3, verdict: "conflict", severity: "low" },
  ]
  const prior = [
    { criterion: 2, verdict: "missing", severity: "low" },
    { criterion: 1, verdict: "unclear", severity: "medium" },
    { criterion: 3, verdict: "supported", severity: "none" },
  ]
  const input = { ...row, playbook: book, latest: { revision: 3, findings }, pending: { expires: 20 } }
  for (const revision of [3, 4]) {
    assert.deepEqual(summarisePlaybook({ ...input, previous: { revision, findings: prior } }).weaker, [])
  }
  assert.deepEqual(summarisePlaybook(input).weaker, [])
  const summary = summarisePlaybook({ ...input, previous: { revision: 1, findings: prior } })
  assert.deepEqual(summary.weaker, [2, 3])
  assert.deepEqual([summary.gaps, summary.unclear, summary.conflicts, summary.missing], [3, 1, 1, 1])
  const data = { agreements: [row, { ...row, projectId: randomUUID(), clientIds: [] }], records: [summary] }
  const rows = playbookRows(data, book, 10)
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].flags, { all: true, weaker: true, attention: true, pending: true, stale: false, unchecked: false })
  assert(!playbookRows(data, book, 20)[0].flags.pending)
  const fresh = playbookRows(data, { ...book, version: 3 }, 10)[0]
  assert(fresh.flags.unchecked && !fresh.flags.weaker && !fresh.flags.pending)
  const edited = playbookRows({ ...data, agreements: [{ ...row, revision: 4 }] }, book, 21)[0]
  assert(edited.flags.stale && !edited.flags.attention && !edited.flags.weaker)
  const fixed = summarisePlaybook({ ...input, previous: input.latest, latest: { revision: 4,
    findings: findings.map(row => ({ ...row, verdict: "supported", severity: "none" })) } })
  assert.equal(fixed.gaps, 0)
  assert.deepEqual(fixed.weaker, [])
})
