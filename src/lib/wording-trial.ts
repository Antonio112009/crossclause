// SPDX-License-Identifier: AGPL-3.0-only
import type { BatchIssue, QuoteDetails } from "./memory-dashboard.ts"
import { affectedNodes, type NodeKey, type ProjectMap } from "./project-link-map.ts"

export const trialLimit = 16_000
export type TrialRole = "supplier" | "customer"
export type TrialKind = "loss" | "conflict" | "followUp"
export type TrialRequest = {
  trialStamp: string
  mapProjectId: string
  root: NodeKey
  revision: number
  original: string
  replacement: string
  role: TrialRole
  locale: "en-GB" | "ru"
}
export type TrialFinding = {
  key: NodeKey
  kind: TrialKind
  alternative: string
  quote: string
  reason: string
  suggestion: string
}
export type TrialResult =
  | (QuoteDetails & { status: "preview"; maxPence: number; approval: string; clauses: number; documents: number })
  | { status: "analysed"; pence: number; model: string; findings: TrialFinding[] }
  | { status: BatchIssue; pence?: number }

type Route = { direction: "incoming" | "outgoing"; via: NodeKey[] }

// The review includes the entire source agreement, even clauses off the
// visible path. Identify the first gap before offering a paid assessment.
export function trialBlocker(map: ProjectMap, root: NodeKey, paths: ReadonlyMap<NodeKey, Route>) {
  const prefix = root.split(":")[0] + ":"
  return map.unresolved.find(link => link.from.startsWith(prefix) || paths.has(link.from))?.from
}

// Keep the two walks separate. A second clause referring to the same definition
// is not necessarily affected by an edit to the first one.
export function trialPaths(map: ProjectMap, root: NodeKey) {
  const paths = new Map<NodeKey, Route>()
  for (const { id, via } of affectedNodes(root, map.links)) paths.set(id, { direction: "incoming", via: via.toReversed() })
  const reverse = map.links.map(({ from, to }) => ({ from: to, to: from }))
  for (const { id, via } of affectedNodes(root, reverse)) {
    if ((paths.get(id)?.via.length ?? Infinity) > via.length) paths.set(id, { direction: "outgoing", via: via.toReversed() })
  }
  return paths
}

// Model-only matches are visible on the canvas without inventing new arrows.
export function trialMap(map: ProjectMap, keys: Set<NodeKey>): ProjectMap {
  return {
    contracts: map.contracts.map(contract => ({ ...contract, nodes: contract.nodes.filter(node => keys.has(node.key)) }))
      .filter(contract => contract.nodes.length),
    links: map.links.filter(link => keys.has(link.from) && keys.has(link.to)),
    unresolved: map.unresolved.filter(link => keys.has(link.from)),
  }
}
