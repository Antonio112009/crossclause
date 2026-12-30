// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { referencePath } from "../../../src/lib/reference-path.ts"

const card = (x, y) => ({ x, y, width: 254, height: 148 })
const exit = box => ({ x: box.x + box.width, y: box.y + box.height / 2 })
const entry = box => ({ x: box.x, y: box.y + box.height / 2 })

function checkRoute(from, to, obstacles = []) {
  const a = exit(from), b = entry(to)
  const boxes = [from, to, ...obstacles]
  const path = referencePath(a, b, boxes)
  assert.ok(path?.includes(" Q"), path)
  assert.equal(path, referencePath(a, b, boxes.toReversed()))
  const commands = path.split(/ (?=[MLQ])/).map(step => step.slice(1).split(" ").map(Number))
  assert.deepEqual(commands.shift(), [a.x, a.y])
  assert.equal(commands[0][1], a.y)
  assert.ok(commands[0][0] > a.x)
  assert.deepEqual(commands.at(-1), [b.x, b.y])
  assert.equal(commands.at(-2).at(-1), b.y)
  assert.ok(commands.at(-2).at(-2) < b.x)
  let x = a.x, y = a.y
  for (const command of commands) {
    // The triangle containing each quadratic bend must also clear the text.
    const xs = [x, command[0], command.at(-2)]
    const ys = [y, command[1], command.at(-1)]
    for (const box of boxes) {
      assert.ok(Math.max(...xs) <= box.x || Math.min(...xs) >= box.x + box.width ||
        Math.max(...ys) <= box.y || Math.min(...ys) >= box.y + box.height, path)
    }
    x = command.at(-2)
    y = command.at(-1)
  }
}

test("LNK-012 keep clear adjacent curves even with a slight offset between handles and card bounds", () => {
  assert.equal(referencePath({ x: 253, y: 74 }, { x: 343, y: 164 }, [card(0, 0), card(342, 90)]), undefined)
})

test("LNK-012 route a skipped reference around the intermediate clause and its contract heading", () => {
  const header = { x: -28, y: -180, width: 994, height: 62 }
  checkRoute(card(0, 0), card(684, -90), [card(342, 0), header, card(684, 90)])
  checkRoute(card(0, 0), card(1026, 0), [card(342, 0), card(684, 0), { ...header, y: -80 }])
})

test("LNK-012 take reverse links outside both cards and pass between stacked clauses", () => {
  checkRoute(card(342, 0), card(0, 0))
  checkRoute(card(0, 0), card(0, 180))
  checkRoute(card(684, 180), card(0, 0), [card(342, 90), card(0, 180), card(684, 0)])
})

test("LNK-012 fall back to the default edge when many dragged cards would create a dense routing grid", () => {
  const boxes = Array.from({ length: 200 }, (_, i) => card(i * 342, i * 180))
  assert.equal(referencePath(exit(boxes[0]), entry(boxes.at(-1)), boxes), undefined)
})
