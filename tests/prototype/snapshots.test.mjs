// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { addClause, initialOrder, moveClause, removeClause, sample } from "../../src/lib/contract.ts"
import { compareSnapshots, listSnapshots, storeSnapshot } from "../../src/lib/snapshots.ts"

const first = "62af0c9b-e2ed-45d7-b73f-97551be08e54"
const second = "ee509e0d-a4e0-4553-aafd-6357cf22740e"

class MemoryStorage {
  contents = new Map()
  get length() { return this.contents.size }
  key(index) { return [...this.contents.keys()][index] ?? null }
  getItem(key) { return this.contents.get(key) ?? null }
  setItem(key, value) { this.contents.set(key, value) }
}

function fixture() {
  return { order: [...initialOrder], clauses: structuredClone(sample) }
}

test("DOC-004 named local versions retain independent copies and cannot be overwritten by ID", () => {
  const storage = new MemoryStorage()
  const draft = fixture()
  const snapshot = { id: first, name: "  Before review ", draft, createdAt: "2026-12-16T22:00:00.000Z" }
  storeSnapshot(storage, snapshot)
  draft.clauses.services.content[0].content[0].text = "Changed services."
  assert.throws(() => storeSnapshot(storage, snapshot), /already exists/)
  storeSnapshot(storage, { ...snapshot, id: second, name: "After review", createdAt: "2026-12-16T22:01:00.000Z" })
  const { snapshots, unreadable } = listSnapshots(storage)
  assert.equal(unreadable, 0)
  assert.deepEqual(snapshots.map(value => value.name), ["After review", "Before review"])
  assert.equal(snapshots[0].draft.clauses.services.content[0].content[0].text, "Changed services.")
  assert.notEqual(snapshots[1].draft.clauses.services.content[0].content[0].text, "Changed services.")
})

test("DOC-004 invalid or unwritable versions leave other saved versions intact", () => {
  const storage = new MemoryStorage()
  const data = { id: first, name: "Baseline", draft: fixture(), createdAt: "2026-12-16T22:00:00.000Z" }
  storeSnapshot(storage, data)
  assert.throws(() => storeSnapshot(storage, { ...data, id: second, name: "   " }), /Invalid snapshot details/)
  const setItem = storage.setItem
  storage.setItem = () => { throw Error("Storage unavailable") }
  assert.throws(() => storeSnapshot(storage, { ...data, id: second }), /Storage unavailable/)
  storage.setItem = setItem
  const key = storage.key(0)
  storage.setItem(key.replace(first, second), "unreadable")
  const { snapshots, unreadable } = listSnapshots(storage)
  assert.equal(snapshots.length, 1)
  assert.equal(snapshots[0].id, first)
  assert.equal(unreadable, 1)
})

test("DOC-004 relative order distinguishes edited and moved clauses from insertions and removals", () => {
  const before = fixture()
  const addedId = "clause-" + first
  const inserted = addClause(before, "definitions", addedId, "New clause")
  assert.deepEqual(compareSnapshots(before, inserted).map(change => [change.id, change.kinds]), [[addedId, ["Added"]]])
  assert.deepEqual(compareSnapshots(before, removeClause(before, "services")).map(change => [change.id, change.kinds]),
    [["services", ["Removed"]]])
  const edited = moveClause(fixture(), "acceptance", -1)
  edited.clauses.payment.content[0].content[0].text = "Changed payment."
  assert.deepEqual(compareSnapshots(before, edited).map(change => [change.id, change.kinds]), [
    ["acceptance", ["Moved"]], ["services", ["Moved"]], ["payment", ["Edited"]],
  ])
})
