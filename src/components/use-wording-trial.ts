// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo, useState } from "react"
import { useLocale } from "next-intl"
import { inspectWordingTrial } from "@/app/workspace/wording-trial"
import { localTrial } from "@/lib/wording-local"
import { trialBlocker, trialLimit, trialMap, trialPaths, type TrialKind, type TrialResult, type TrialRole } from "@/lib/wording-trial"
import type { NodeKey, ProjectMap, ProjectMapContract, ProjectMapNode } from "@/lib/project-link-map"

type Entry = { clause: ProjectMapNode; contract: ProjectMapContract }
type Experiment = {
  root: NodeKey
  original: string
  wording: string
  role: TrialRole
  snapshot: string
  result?: TrialResult
  pending?: "pricing" | "running"
}

const severity = { loss: 3, conflict: 2, followUp: 1 }

export function useWordingTrial(map: ProjectMap, all: Map<NodeKey, Entry>, initial?: NodeKey) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const snapshot = useMemo(() => JSON.stringify([locale, map.trialStamp, map.editor, map.projectId, map.workingChanges,
    map.contracts.map(c => [c.id, c.revision, c.canTrial]), map.links, map.unresolved]), [locale, map])
  function begin(root: NodeKey): Experiment | undefined {
    const entry = all.get(root)
    if (!entry?.contract.canTrial || !entry.clause.text) return
    return { root, original: entry.clause.text, wording: entry.clause.text, role: "supplier", snapshot }
  }
  const [session, set] = useState(() => initial && begin(initial))
  const entry = session && all.get(session.root)
  const trial = session && entry && session.snapshot === snapshot && entry.clause.text === session.original
    ? session : undefined
  // Discard the old request permanently, even if an earlier snapshot is restored.
  if (session && !trial) set(undefined)

  const root = trial?.root
  const paths = useMemo(() => root && trialPaths(map, root), [map, root])
  const missing = root && paths && trialBlocker(map, root, paths)
  const replacement = trial?.wording.trim() ?? ""
  const changed = !!trial && !!replacement && replacement !== trial.original.trim()
  const valid = changed && replacement.length <= trialLimit
  const local = useMemo(() => valid && root && trial
    ? localTrial(map, root, replacement, trial.role).sort((a, b) => severity[b.kind] - severity[a.kind]) : [],
    [map, root, replacement, trial?.role, valid])
  const findings = trial?.result?.status === "analysed" ? trial.result.findings : undefined
  const view = useMemo(() => {
    if (!root || !paths) return
    const keys = new Set([root, ...paths.keys()])
    for (const finding of findings ?? []) keys.add(finding.key)
    return trialMap(map, keys)
  }, [map, root, paths, findings])
  const marks = new Map<NodeKey, TrialKind>()
  for (const finding of [...local, ...findings ?? []]) {
    const previous = marks.get(finding.key)
    if (!previous || severity[finding.kind] > severity[previous]) marks.set(finding.key, finding.kind)
  }

  function update(patch: Partial<Pick<Experiment, "role" | "wording">>) {
    if (trial && trial.pending !== "running") set({ ...trial, ...patch, result: undefined, pending: undefined })
  }
  async function review(approval?: string) {
    const { projectId, editor } = map
    if (!trial || trial.pending || !valid || missing || !entry?.contract.revision || !editor || !projectId || !map.trialStamp || map.workingChanges) return
    const waiting: Experiment = { ...trial, result: undefined, pending: approval ? "running" : "pricing" }
    set(waiting)
    const result = await inspectWordingTrial(editor.organisationId, editor.actorId, {
      mapProjectId: projectId, trialStamp: map.trialStamp, root: trial.root, revision: entry.contract.revision, original: trial.original,
      replacement, role: trial.role, locale,
    }, approval).catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
    // A response for an abandoned draft must never be attached to a new trial.
    set(current => current === waiting ? { ...current, pending: undefined, result } : current)
  }

  return {
    start: (key: NodeKey) => set(begin(key)), close: () => set(undefined),
    active: trial && entry && paths && view && {
      ...trial, entry, paths, view, valid, changed, local, marks, all, dirty: map.workingChanges, update, review,
      blocker: missing && all.get(missing),
      clear: () => update({}), reset: () => update({ wording: trial.original }),
    },
  }
}

export type ActiveTrial = NonNullable<ReturnType<typeof useWordingTrial>["active"]>
