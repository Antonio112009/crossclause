// SPDX-License-Identifier: AGPL-3.0-only
import type { NegotiationClause, ReturnChange } from "./negotiation.ts"

// Preserve case, punctuation, negations and numbers. Line wrapping in the
// returned file can differ from the editor's paragraph boundaries.
const compact = (value: string) => value.trim().replace(/\s+/gu, " ")
const words = (value: string) => new Set(value.toLowerCase().match(/[\p{L}\p{N}]+/gu))

function uniqueIndex(values: string[]) {
  const index = new Map<string, number | null>()
  values.forEach((value, position) => {
    if (value) index.set(value, index.has(value) ? null : position)
  })
  return index
}

type Marker = { start: number; number?: string; heading?: number | null; inline: string }
type Passage = { raw: string; body: string; number?: string; heading?: number | null; match?: number; uncertain: boolean }

function passages(lines: string[], sent: NegotiationClause[], numbers: Map<string, number>): Passage[] {
  const headings = sent.map(item => compact(item.heading))
  const byHeading = uniqueIndex(headings)
  const markers: Marker[] = []
  lines.forEach((line, start) => {
    const prefix = /^(?:(?:clause|section|пункт)\s+)?(\d+(?:\.\d+)*)([.):])?\s+(.+)$/iu.exec(line)
    const heading = compact(prefix?.[3] ?? line)
    const number = prefix?.[1]
    const index = number ? numbers.get(number) : undefined
    const named = index !== undefined && headings[index] === heading ? index : byHeading.get(heading)
    // "14 days" and "2026 dates" must not start a new section.
    if (named === undefined && !prefix?.[2] && !number?.includes(".")) return
    markers.push({ start, number, heading: named, inline: named === undefined ? prefix![3] : "" })
  })

  const plain = (raw: string): Passage => ({ raw, body: raw, uncertain: false })
  if (!markers.length) return sent.length === 1 ? [plain(lines.join("\n"))] : lines.map(plain)

  // A Word contents list can repeat every heading before the actual body.
  // Keep the entire front matter visible as one unmatched passage.
  if (lines[markers[0].start - 1] === "Contents") {
    const seen = new Set<number>()
    for (const [index, item] of markers.entries()) {
      if (item.heading == null) break
      if (seen.has(item.heading)) {
        markers.splice(0, index)
        break
      }
      seen.add(item.heading)
      if (item.start + 1 !== markers[index + 1]?.start) break
    }
  }
  const passages: Passage[] = []
  if (markers[0].start) passages.push(plain(lines.slice(0, markers[0].start).join("\n")))
  markers.forEach(({ start, number, heading, inline }, i) => {
    const end = markers[i + 1]?.start
    const raw = lines.slice(start, end).join("\n")
    const body = [inline, ...lines.slice(start + 1, end)].filter(Boolean).join("\n")
    passages.push({ raw, number, heading, body, uncertain: heading === null })
  })
  return passages
}

// A label may have disappeared during copying. Only suggest a link for a
// distinctive overlap. Common words have a bounded number of postings, so
// thousands of near-identical lines cannot cause an all-pairs comparison.
function inferLinks(sent: NegotiationClause[]) {
  const index = new Map<string, number[]>()
  const sizes = sent.map(({ text }, position) => {
    const tokens = words(text)
    for (const token of tokens) {
      const positions = index.get(token) ?? []
      if (positions.length <= 12) {
        positions.push(position)
        index.set(token, positions)
      }
    }
    return tokens.size
  })
  return (body: string) => {
    const tokens = words(body)
    const counts = new Map<number, number>()
    for (const token of tokens) {
      const positions = index.get(token)
      if (!positions || positions.length > 12) continue
      for (const i of positions) counts.set(i, (counts.get(i) ?? 0) + 1)
    }
    let best = 0, second = 0, match: number | undefined
    for (const [i, overlap] of counts) {
      if (overlap < 2) continue
      const score = 2 * overlap / (sizes[i] + tokens.size)
      if (score > best) {
        second = best
        best = score
        match = i
      } else second = Math.max(score, second)
    }
    if (best >= 0.6 && best - second >= 0.15) return match
  }
}

// Keep a longest sequence in its original relative order. In particular,
// moving the final clause to the start should only flag one move.
function inOrder(pieces: Passage[]) {
  const positions = pieces.flatMap(piece => piece.match === undefined ? [] : [piece.match])
  const length = positions.map(() => 1)
  const parent = positions.map(() => -1)
  let last = -1
  for (let i = 0; i < positions.length; i++) {
    for (let j = 0; j < i; j++) {
      if (positions[j] < positions[i] && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1
        parent[i] = j
      }
    }
    if (last === -1 || length[i] >= length[last]) last = i
  }
  const stable = new Set<number>()
  for (let i = last; i >= 0; i = parent[i]) stable.add(positions[i])
  return stable
}

export function compareReturn(sent: NegotiationClause[], text: string, target?: string): ReturnChange[] {
  const raw = text.trim()
  if (!raw) return []
  const addition = (incoming: string): ReturnChange => ({ clause: null, kind: "add", incoming, uncertain: true })
  if (target !== undefined) {
    const clause = sent.find(item => item.clause === target)
    if (!clause) return [addition(raw)]
    return compact(clause.text) === compact(raw) ? [] : [{ clause: target, kind: "replace", incoming: raw, uncertain: false }]
  }

  const numbers = new Map(sent.map((item, i) => [item.clause, i]))
  const pieces = passages(raw.split(/\r\n?|\n/u).map(line => line.trim()).filter(Boolean), sent, numbers)
  // Avoid thousands of interactive rows for a badly segmented or adversarial file.
  if (pieces.length > 512 || sent.length > 512) return [addition(raw)]
  const bodies = sent.map(item => compact(item.text))
  const byBody = uniqueIndex(bodies)
  const taken = new Set<number>()
  function link(piece: Passage, index: number | undefined) {
    if (index === undefined || taken.has(index)) return
    piece.match = index
    taken.add(index)
  }
  // Resolve all strong anchors before a renumbered or newly inserted clause
  // can consume the position of a later, more reliable match.
  const duplicate = new Set<number>()
  for (const piece of pieces) {
    if (piece.heading == null) continue
    if (taken.has(piece.heading)) duplicate.add(piece.heading)
    link(piece, piece.heading)
  }
  for (const piece of pieces) {
    if (piece.match === undefined && piece.heading === undefined) link(piece, byBody.get(compact(piece.body)) ?? undefined)
  }
  const infer = inferLinks(sent)
  for (const piece of pieces) {
    if (piece.match !== undefined || piece.heading !== undefined) continue
    if (piece.number) link(piece, numbers.get(piece.number))
    if (piece.match === undefined) link(piece, infer(piece.body))
    piece.uncertain = true
  }
  // A very short change such as “14 days” to “45 days” may share only
  // one word. Use its position only if all other unlabelled passages line up.
  if (pieces.length === sent.length && taken.size === sent.length - 1 &&
      pieces.every((piece, i) => piece.heading === undefined && !piece.number &&
        (piece.match === undefined || piece.match === i))) {
    const gap = pieces.findIndex(piece => piece.match === undefined)
    link(pieces[gap], gap)
  }
  const changes: ReturnChange[] = []
  const unmatched: ReturnChange[] = []
  const stable = inOrder(pieces)
  for (const piece of pieces) {
    const index = piece.match
    if (index === undefined) {
      unmatched.push(addition(piece.raw))
      continue
    }
    const { clause } = sent[index]
    const moved = !stable.has(index) || (piece.number !== undefined && piece.number !== clause)
    if (moved) changes.push({ clause, kind: "move", incoming: piece.raw, uncertain: true })
    else if (bodies[index] !== compact(piece.body)) changes.push({
      clause, kind: piece.body ? "replace" : "omit", incoming: piece.body,
      uncertain: !piece.body || piece.uncertain || duplicate.has(index),
    })
  }
  sent.forEach(({ clause }, i) => {
    if (!taken.has(i)) changes.push({ clause, kind: "omit", incoming: "", uncertain: true })
  })
  return changes.concat(unmatched)
}
