// SPDX-License-Identifier: AGPL-3.0-only
type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }

function rounded(points: Point[]) {
  const corners = points.filter(({ x, y }, i) =>
    i === 0 || i === points.length - 1 || (points[i - 1].x !== points[i + 1].x && points[i - 1].y !== points[i + 1].y))
  let d = `M${corners[0].x} ${corners[0].y}`
  for (let i = 1; i < corners.length - 1; i++) {
    const { x, y } = corners[i]
    const a = corners[i - 1], b = corners[i + 1]
    const radius = Math.min(12, Math.hypot(a.x - x, a.y - y) / 2, Math.hypot(b.x - x, b.y - y) / 2)
    const towards = (p: Point) => `${x + Math.sign(p.x - x) * radius} ${y + Math.sign(p.y - y) * radius}`
    d += ` L${towards(a)} Q${x} ${y} ${towards(b)}`
  }
  return d + ` L${corners.at(-1)!.x} ${corners.at(-1)!.y}`
}

/** Leave clear forward curves to React Flow. For detours, search the lanes
 * alongside card edges, keeping both handles horizontal and penalising bends. */
export function referencePath(start: Point, end: Point, boxes: readonly Box[]): string | undefined {
  const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y)
  if (end.x > start.x && !boxes.some(box => box.x + box.width > start.x + 4 && box.x < end.x - 4 &&
    box.y < bottom + 12 && box.y + box.height > top - 12)) return

  const exit = start.x + 24, entry = end.x - 32
  const obstacles = boxes.map(({ x, y, width, height }) =>
    ({ left: x - 12, right: x + width + 12, top: y - 12, bottom: y + height + 12 }))
  const axis = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)
  const xs = axis([exit, entry].concat(obstacles.flatMap(box => [box.left, box.right])))
  const ys = axis([start.y, end.y].concat(obstacles.flatMap(box => [box.top, box.bottom])))
  const width = xs.length, size = width * ys.length
  // A large number of independently moved nodes can create a dense grid.
  if (size > 80_000) return
  const index = (x: number, y: number) => ys.indexOf(y) * width + xs.indexOf(x)

  // Each grid point owns the segments to its right and below. Block segments
  // through a card even if both endpoints happen to lie on its boundary.
  const right = new Uint8Array(size), down = new Uint8Array(size)
  for (const box of obstacles) {
    const left = xs.indexOf(box.left), limit = xs.indexOf(box.right)
    const first = ys.indexOf(box.top), last = ys.indexOf(box.bottom)
    for (let row = first; row < last; row++) {
      const offset = row * width
      down.fill(1, offset + left + 1, offset + limit)
      if (row > first) right.fill(1, offset + left, offset + limit)
    }
  }

  // Keep the cost of horizontal and vertical arrivals separate at each point.
  const source = index(exit, start.y), target = index(entry, end.y)
  const costs = new Float64Array(size * 2).fill(Infinity)
  const previous = new Int32Array(size * 2).fill(-1)
  const queue = new Set([source])
  costs[source] = 0
  for (const step of queue) {
    queue.delete(step)
    if (costs[step] >= Math.min(costs[target], costs[target + size] + 30)) continue
    const at = step % size
    const x = at % width, y = Math.floor(at / width)
    const visit = (next: number, length: number) => {
      const cost = costs[step] + length + ((step >= size) === (next >= size) ? 0 : 30)
      if (cost >= costs[next]) return
      costs[next] = cost
      previous[next] = step
      queue.add(next)
    }
    // Prefer turning early when two equal-length detours are available.
    if (y > 0 && !down[at - width]) visit(at - width + size, ys[y] - ys[y - 1])
    if (y + 1 < ys.length && !down[at]) visit(at + width + size, ys[y + 1] - ys[y])
    if (x > 0 && at !== source && at - 1 !== target && !right[at - 1]) visit(at - 1, xs[x] - xs[x - 1])
    if (x + 1 < width && !right[at]) visit(at + 1, xs[x + 1] - xs[x])
  }
  const finish = costs[target] <= costs[target + size] + 30 ? target : target + size
  // Dragging a card over a handle can temporarily close every route.
  if (!Number.isFinite(costs[finish])) return
  const points = [end]
  for (let step = finish; step !== -1; step = previous[step]) {
    const at = step % size
    points.push({ x: xs[at % width], y: ys[Math.floor(at / width)] })
  }
  return rounded([...points, start].reverse())
}
