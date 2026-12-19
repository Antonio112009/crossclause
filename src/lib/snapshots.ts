// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline, clauseWithParent, type ClauseNumber } from "./clause-hierarchy.ts"
import { excerpt, readDraft, storageKey, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"

export type LocalSnapshot = { id: string; name: string; createdAt: string; draft: OrderedDraft }
type SnapshotStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem">

const prefix = storageKey + ":snapshot:"
const snapshotId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

export const snapshotNameLimit = 80

export function validSnapshotName(value: unknown): value is string {
  return typeof value === "string" && value === value.trim() && value.length > 0 && value.length <= snapshotNameLimit && !/[\r\n]/.test(value)
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string") return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value
}

export function storeSnapshot(storage: SnapshotStorage, snapshot: LocalSnapshot) {
  const name = snapshot.name.trim()
  const key = prefix + snapshot.id
  if (!snapshotId.test(snapshot.id) || !validSnapshotName(name) || !validDate(snapshot.createdAt)) {
    throw Error("Invalid snapshot details")
  }
  if (storage.getItem(key) !== null) throw Error("Snapshot already exists")
  const draft = readDraft(JSON.stringify({ version: 3, ...snapshot.draft }))
  storage.setItem(key, JSON.stringify({
    version: 1, id: snapshot.id, name, createdAt: snapshot.createdAt, draft: { version: 3, ...draft },
  }))
}

export function listSnapshots(storage: SnapshotStorage) {
  const snapshots: LocalSnapshot[] = []
  let unreadable = 0
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key?.startsWith(prefix)) continue
    const raw = storage.getItem(key)
    if (raw === null) continue
    try {
      const row = JSON.parse(raw)
      const id = key.slice(prefix.length)
      if (row?.version !== 1 || row.id !== id || !snapshotId.test(id) ||
        !validSnapshotName(row.name) || !validDate(row.createdAt) || !row.draft) {
        throw Error("Invalid snapshot")
      }
      snapshots.push({ id, name: row.name, createdAt: row.createdAt, draft: readDraft(JSON.stringify(row.draft)) })
    } catch {
      unreadable++
    }
  }
  snapshots.sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
  return { snapshots, unreadable }
}

type ChangeKind = "Added" | "Removed" | "Moved" | "Edited"
export type SnapshotChange = {
  id: ClauseId
  title: string
  kinds: ChangeKind[]
  previous?: { number: ClauseNumber; text: string }
  current?: { number: ClauseNumber; text: string }
}

function stableClauseOrder(shared: ClauseId[], previousIndex: ReadonlyMap<ClauseId, number>) {
  const previousPositions = shared.map(id => previousIndex.get(id)!)
  // The longest increasing sequence of old positions is a maximal unchanged order.
  const endingAt: number[] = []
  const predecessor: number[] = []
  for (const [index, position] of previousPositions.entries()) {
    let lower = 0
    let upper = endingAt.length
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2)
      if (previousPositions[endingAt[middle]] < position) lower = middle + 1
      else upper = middle
    }
    predecessor[index] = lower > 0 ? endingAt[lower - 1] : -1
    endingAt[lower] = index
  }

  const stable = new Set<ClauseId>()
  for (let index = endingAt.at(-1) ?? -1; index >= 0; index = predecessor[index]) stable.add(shared[index])
  return stable
}

export function compareSnapshots(previous: OrderedDraft, current: OrderedDraft): SnapshotChange[] {
  const previousOutline = clauseOutline(previous)
  const currentOutline = clauseOutline(current)
  const previousIndex = new Map(previous.order.map((id, index) => [id, index]))
  const currentIndex = new Map(current.order.map((id, index) => [id, index]))
  const currentShared = current.order.filter(id => previousIndex.has(id))
  const stable = stableClauseOrder(currentShared, previousIndex)
  const sequence = new Set([...current.order, ...previous.order])
  const changes: SnapshotChange[] = []
  for (const id of sequence) {
    const before = previousIndex.get(id)
    const after = currentIndex.get(id)
    const kinds: ChangeKind[] = []
    if (before === undefined) kinds.push("Added")
    else if (after === undefined) kinds.push("Removed")
    else {
      if (!stable.has(id) || previousOutline.get(id)?.parent !== currentOutline.get(id)?.parent) kinds.push("Moved")
      if (JSON.stringify(clauseWithParent(previous.clauses[id], null)) !== JSON.stringify(clauseWithParent(current.clauses[id], null))) kinds.push("Edited")
    }
    if (kinds.length) changes.push({
      id, kinds, title: targetTitle(id, after === undefined ? previous.clauses : current.clauses),
      previous: before === undefined ? undefined : {
        number: previousOutline.get(id)!.number, text: excerpt(previous.clauses[id], previousOutline),
      },
      current: after === undefined ? undefined : {
        number: currentOutline.get(id)!.number, text: excerpt(current.clauses[id], currentOutline),
      },
    })
  }
  return changes
}
