// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectMap } from "./project-link-map.ts"

type Box = { x: number; y: number; width: number; height: number }
type Edge = { from: string; to: string }

// Count columns backwards from the destinations. A reference to a card still
// on the stack closes a cycle, so it cannot advance the column again.
function columns(keys: string[], targets: Map<string, string[]>) {
  const seen = new Set<string>()
  const distance = new Map<string, number>()
  for (const root of keys) {
    if (seen.has(root)) continue
    seen.add(root)
    const stack = [{ key: root, edges: targets.get(root)!.values() }]
    while (stack.length) {
      const { key, edges } = stack.at(-1)!
      const next = edges.next()
      if (next.done) {
        let rank = 0
        for (const to of targets.get(key)!) rank = Math.max(rank, (distance.get(to) ?? -1) + 1)
        distance.set(key, rank)
        stack.pop()
      } else if (!seen.has(next.value)) {
        seen.add(next.value)
        stack.push({ key: next.value, edges: targets.get(next.value)!.values() })
      }
    }
  }
  return [...Map.groupBy(keys, key => distance.get(key)!)].sort(([a], [b]) => b - a)
}

/** Align each connected set independently, then pack the sets and isolated cards into rows. */
function arrange(boxes: Map<string, Box>, links: Edge[]) {
  const across = 88
  const down = 32
  const targets = new Map<string, string[]>()
  const neighbours = new Map<string, string[]>()
  for (const key of boxes.keys()) {
    targets.set(key, [])
    neighbours.set(key, [])
  }
  for (const { from, to } of links) {
    targets.get(from)!.push(to)
    neighbours.get(from)!.push(to)
    neighbours.get(to)!.push(from)
  }

  const blocks = []
  const remaining = new Set(boxes.keys())
  let area = 0
  for (const root of remaining) {
    remaining.delete(root)
    const keys = [root]
    for (const key of keys) {
      for (const other of neighbours.get(key)!) if (remaining.delete(other)) keys.push(other)
    }
    let width = 0, height = 0
    const groups = columns(keys, targets)
    for (const [, group] of groups) {
      const column = group.map(key => boxes.get(key)!)
      let y = 0, widest = 0
      for (const box of column) {
        box.x = width
        box.y = y
        widest = Math.max(widest, box.width)
        y += box.height + down
      }
      width += widest + across
      height = Math.max(height, y - down)
    }
    width -= across
    for (const [, group] of groups) {
      const last = boxes.get(group.at(-1)!)!
      const offset = (height - last.y - last.height) / 2
      for (const key of group) boxes.get(key)!.y += offset
    }
    blocks.push({ keys, width, height })
    area += (width + across) * (height + down)
  }

  // Give linked groups the first rows. A project with many disconnected
  // documents should still fit a landscape canvas at a useful zoom.
  blocks.sort((a, b) => b.keys.length - a.keys.length)
  const limit = Math.sqrt(area * 1.7)
  let x = 0, y = 0, width = 0, height = 0
  for (const block of blocks) {
    if (x && x + block.width / 2 > limit) {
      x = 0
      y = height + down
    }
    for (const key of block.keys) {
      const box = boxes.get(key)!
      box.x += x
      box.y += y
    }
    width = Math.max(width, x + block.width)
    height = Math.max(height, y + block.height)
    x += block.width + across
  }
  return { width, height }
}

/** Contract positions are absolute. Clause positions are relative to their contract. */
export function referenceLayout(map: ProjectMap, expanded: ReadonlySet<string>): Map<string, Box> {
  const owner = new Map(map.contracts.flatMap(({ id, nodes }) => nodes.map(node => [node.key, id] as const)))
  const external: Edge[] = []
  const internal = new Map<string, Edge[]>()
  for (const link of map.links) {
    const from = owner.get(link.from), to = owner.get(link.to)
    if (!from || !to) continue
    if (from !== to) external.push({ from, to })
    else {
      if (!internal.has(from)) internal.set(from, [])
      internal.get(from)!.push(link)
    }
  }
  const contracts = new Map<string, Box>()
  const positions = new Map<string, Box>()
  for (const { id, nodes } of map.contracts) {
    const parent = { x: 0, y: 0, width: 284, height: 122 }
    contracts.set(id, parent)
    positions.set(id, parent)
    if (!expanded.has(id) || !nodes.length) continue
    const clauses = new Map<string, Box>()
    for (const { key } of nodes) clauses.set(key, { x: 0, y: 0, width: 254, height: 148 })
    const size = arrange(clauses, internal.get(id) ?? [])
    parent.width = size.width + 56
    parent.height = size.height + 118
    for (const [key, box] of clauses) positions.set(key, { ...box, x: box.x + 28, y: box.y + 90 })
  }
  arrange(contracts, external)
  return positions
}
