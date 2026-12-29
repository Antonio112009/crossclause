// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

const prefix = "C-"
const shortLength = 6

function identifier(id: ClauseId) {
  return id.replace(/^clause-/, "").replaceAll("-", "").toUpperCase()
}

export function clauseCodes(order: readonly ClauseId[]): ReadonlyMap<ClauseId, string> {
  const groups = Map.groupBy(order, id => identifier(id).slice(0, shortLength))
  return new Map(order.map(id => {
    const full = identifier(id)
    const similar = groups.get(full.slice(0, shortLength))!.filter(other => other !== id).map(identifier)
    let length = shortLength
    while (length < full.length && similar.some(other => other.startsWith(full.slice(0, length)))) length++
    return [id, prefix + full.slice(0, length)]
  }))
}

export function matchesClauseCode(code: string, query: string) {
  const entered = query.trim().toUpperCase()
  const value = entered.startsWith(prefix) ? entered.slice(prefix.length) : entered
  // Shorter input would match clause numbers and ordinary words by chance.
  return value.length >= 4 && code.slice(prefix.length).startsWith(value)
}
