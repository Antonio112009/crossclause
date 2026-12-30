// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { referenceLayout } from "../../../src/lib/reference-layout.ts"

const contract = (id, count) => ({ id, nodes: Array.from({ length: count }, (_, i) => ({ key: id + ":" + i })) })
const link = (from, to) => ({ from, to })

function separated(cards) {
  for (const [i, a] of cards.entries()) {
    for (const b of cards.slice(i + 1)) {
      assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
    }
  }
}

function inside(parent, cards) {
  separated(cards)
  for (const { x, y, width, height } of cards) {
    assert.deepEqual([width, height], [254, 148])
    assert.ok(x >= 28 && y >= 90)
    assert.ok(x + width <= parent.width - 28 && y + height <= parent.height - 28)
  }
}

test("LNK-012 place referring clauses and contracts before their destinations, including a branch and a join", () => {
  const contracts = [contract("a", 5), contract("b", 2), contract("c", 1), contract("d", 0)]
  const map = { contracts, links: [link("a:3", "a:1"), link("a:3", "a:2"), link("a:2", "a:0"), link("a:1", "a:0"),
    link("b:1", "a:0"), link("b:0", "a:1"), link("a:2", "c:0")] }
  const before = structuredClone(map)
  for (const expanded of [new Set(), new Set(["a"]), new Set(["a", "b", "c", "d"])]) {
    const layout = referenceLayout(map, expanded)
    separated(contracts.map(c => layout.get(c.id)))
    for (const { id, nodes } of contracts) {
      const parent = layout.get(id)
      if (expanded.has(id)) inside(parent, nodes.map(node => layout.get(node.key)))
      else {
        assert.deepEqual([parent.width, parent.height], [284, 122])
        assert.ok(nodes.every(node => !layout.has(node.key)))
      }
    }
    const precedes = (a, b) => assert.ok(layout.get(a).x + layout.get(a).width + 75 <= layout.get(b).x)
    precedes("b", "a")
    precedes("a", "c")
    if (expanded.has("a")) for (const { from, to } of map.links.slice(0, 4)) precedes(from, to)
  }
  assert.deepEqual(map, before)
})

test("LNK-012 arrange isolated cards in rows and keep cycles deterministic at both levels", () => {
  const contracts = [contract("a", 80), contract("b", 3), ...Array.from({ length: 20 }, (_, i) => contract("other" + i, 1))]
  const map = { contracts, links: [link("a:1", "a:0"), link("a:0", "a:1"), link("b:2", "a:1"), link("a:0", "b:1")] }
  const layout = referenceLayout(map, new Set(["a", "b"]))
  assert.deepEqual(layout, referenceLayout(map, new Set(["b", "a"])))
  separated(contracts.map(c => layout.get(c.id)))
  const parent = layout.get("a")
  inside(parent, contracts[0].nodes.map(node => layout.get(node.key)))
  assert.ok(parent.width < 4000 && parent.height < 3000)
  assert.ok(new Set(contracts.slice(2).map(c => layout.get(c.id).x)).size > 1)
  const few = referenceLayout({ contracts: contracts.slice(2, 6), links: [] }, new Set())
  assert.equal(new Set([...few.values()].map(box => box.y)).size, 2)
})

test("LNK-012 handle a long circular chain without recursion", () => {
  const count = 12_000
  const group = contract("a", count)
  const links = group.nodes.map(({ key }, i) => link(key, group.nodes[(i + 1) % count].key))
  const layout = referenceLayout({ contracts: [group], links }, new Set(["a"]))
  assert.equal(layout.size, count + 1)
  assert.ok(layout.get("a:0").x < layout.get("a:11999").x)
})
