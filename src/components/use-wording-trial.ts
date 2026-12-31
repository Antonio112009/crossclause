// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo, useState } from "react"
import { useLocale } from "next-intl"
import { inspectWordingOptions, inspectWordingTrial } from "@/app/workspace/wording-trial"
import { localTrial } from "@/lib/wording-local"
import { compactWording, optionLimit, type OptionResult } from "@/lib/wording-options"
import { localProtection } from "@/lib/wording-protection"
import { trialBlocker, trialLimit, trialMap, trialPaths, type TrialKind, type TrialResult, type TrialRole } from "@/lib/wording-trial"
import type { NodeKey, ProjectMap, ProjectMapContract, ProjectMapNode } from "@/lib/project-link-map"

type Entry = { clause: ProjectMapNode; contract: ProjectMapContract }
type Experiment = {
  root: NodeKey
  original: string
  alternatives: string[]
  index: number
  comparing: boolean
  role: TrialRole
  snapshot: string
  result?: TrialResult | OptionResult
  request?: { stage: "pricing" | "running" }
}

const severity = { loss: 3, conflict: 2, followUp: 1 }

function optionError(original: string, alternatives: string[], index: number) {
  const text = compactWording(alternatives[index])
  if (alternatives[index].length > trialLimit || original.length > trialLimit) return "long"
  if (!text) return "empty"
  if (text === compactWording(original)) return "same"
  if (alternatives.slice(0, index).some(value => compactWording(value) === text)) return "duplicate"
}

export function useWordingTrial(map: ProjectMap, all: Map<NodeKey, Entry>, initial?: NodeKey) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const snapshot = useMemo(() => JSON.stringify([locale, map.trialStamp, map.editor, map.projectId, map.workingChanges,
    map.contracts.map(c => [c.id, c.revision, c.canTrial]), map.links, map.unresolved]), [locale, map])
  function begin(root: NodeKey): Experiment | undefined {
    const entry = all.get(root)
    if (!entry?.contract.canTrial || !entry.clause.text) return
    return { root, original: entry.clause.text, alternatives: [entry.clause.text], index: 0, comparing: false, role: "supplier", snapshot }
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
  const options = useMemo(() => !trial ? [] : trial.alternatives.map((wording, index) => {
    const error = optionError(trial.original, trial.alternatives, index)
    const local = error ? [] : localTrial(map, trial.root, wording.trim(), trial.role)
      .sort((a, b) => severity[b.kind] - severity[a.kind])
    const protection = error ? undefined : localProtection(trial.original, wording)
    return { wording, error, local, protection }
  }), [map, root, trial?.original, trial?.alternatives, trial?.role])
  const active = trial && options[trial.index]
  const answer = trial?.result?.status === "analysed" ? trial.result : undefined
  const assessments = answer && "options" in answer ? answer.options : undefined
  const findings = answer && "findings" in answer ? answer.findings : assessments?.[trial?.index ?? 0]?.findings
  const view = useMemo(() => {
    if (!root || !paths) return
    const keys = new Set([root, ...paths.keys()])
    for (const finding of findings ?? []) keys.add(finding.key)
    return trialMap(map, keys)
  }, [map, root, paths, findings])
  const marks = new Map<NodeKey, TrialKind>()
  for (const finding of [...active?.local ?? [], ...findings ?? []]) {
    const previous = marks.get(finding.key)
    if (!previous || severity[finding.kind] > severity[previous]) marks.set(finding.key, finding.kind)
  }
  if (trial && options.length > 1 && (assessments?.[trial.index] ?? active?.protection)?.[trial.role].level === "weaker") {
    marks.set(trial.root, "loss")
  }

  // Changing the selection is free. Any change to the comparison itself
  // invalidates the whole set, including a quote still being prepared.
  function pick(index: number, comparing = false) {
    set(current => current && current.alternatives[index] !== undefined
      ? { ...current, index, comparing: comparing && current.alternatives.length > 1 } : current)
  }
  function revise(change: (current: Experiment) => Partial<Experiment>) {
    set(current => !current || current.request?.stage === "running" ? current
      : { ...current, ...change(current), result: undefined, request: undefined })
  }
  function edit(index: number, value: string) {
    revise(current => ({ alternatives: current.alternatives.with(index, value) }))
  }
  function add() {
    if (!trial || options.length >= optionLimit) return
    revise(current => ({ alternatives: [...current.alternatives, current.original], index: current.alternatives.length }))
  }
  function remove(index: number) {
    if (!trial || options.length < 2) return
    revise(current => {
      const alternatives = current.alternatives.filter((_, i) => i !== index)
      return { alternatives, comparing: current.comparing && alternatives.length > 1,
        index: Math.min(current.index - Number(index < current.index), alternatives.length - 1) }
    })
  }
  const validSet = options.every(option => !option.error)
  async function review(approval?: string) {
    const { projectId, editor, trialStamp } = map
    if (!trial || trial.request || !validSet || missing || !entry?.contract.revision || !editor || !projectId ||
        !trialStamp || map.workingChanges) return
    const request = { stage: approval ? "running" as const : "pricing" as const }
    set({ ...trial, result: undefined, request })
    const base = { mapProjectId: projectId, trialStamp, root: trial.root, revision: entry.contract.revision,
      original: trial.original, role: trial.role, locale } as const
    const alternatives = trial.alternatives.map(text => text.trim())
    const result = await (alternatives.length > 1
      ? inspectWordingOptions(editor.organisationId, editor.actorId, { ...base, alternatives }, approval)
      : inspectWordingTrial(editor.organisationId, editor.actorId, { ...base, replacement: alternatives[0] }, approval))
      .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
    set(current => current?.request === request ? { ...current, request: undefined, result } : current)
  }

  return {
    start: (key: NodeKey) => set(begin(key)), close: () => set(undefined),
    active: trial && entry && active && paths && view && {
      ...trial, ...active, pending: trial.request?.stage, options, validSet, entry, paths, view, marks, all, assessments,
      changed: !!active.wording.trim() && active.wording.trim() !== trial.original.trim(), valid: !active.error,
      dirty: map.workingChanges, review, pick, edit, add, remove, roleChange: (role: TrialRole) => revise(() => ({ role })),
      blocker: missing && all.get(missing), clear: () => revise(() => ({})), reset: () => edit(trial.index, trial.original),
    },
  }
}

export type ActiveTrial = NonNullable<ReturnType<typeof useWordingTrial>["active"]>
