// SPDX-License-Identifier: AGPL-3.0-only
import type { ConfirmedDraft } from "./draft-save.ts"
import { frameLink, impactPaths, scenarioEdits, scenarioFrame, type ScenarioFrame } from "./scenario-impact.ts"
import { scenarioSignals } from "./scenario-rules.ts"
import { scenarioIds, type ScenarioAnswer, type ScenarioEvidence, type ScenarioFinding, type ScenarioId,
  type ScenarioReading, type ScenarioReport, type ScenarioRole, type ScenarioSettings } from "./scenarios.ts"

type Outcome = Pick<ScenarioFinding, "change" | "reason">

export function protectedRole(briefRole?: string | null): ScenarioRole {
  return /^(client|customer|buyer|purchaser|заказчик|клиент)$/iu.test(briefRole?.trim() ?? "") ? "client" : "supplier"
}

export function initialScenarios(revision: number, briefRole?: string | null): ScenarioSettings {
  const role = protectedRole(briefRole)
  const answers = Object.fromEntries(scenarioIds.map(id => [id, "unknown"])) as Record<ScenarioId, ScenarioAnswer>
  return { baseline: Math.max(1, revision - 1), role, answers, selected: [...scenarioIds], automatic: false }
}

export function includedScenarios(settings: ScenarioSettings) {
  return scenarioIds.filter(id => settings.selected.includes(id) && settings.answers[id] !== "no")
}

function reading(frame: ScenarioFrame, id: ScenarioId, role: ScenarioRole, evaluate: typeof scenarioSignals): ScenarioReading {
  const evidence = evaluate(id, role, frame.passages).map(signal => {
    if (!signal.quote.trim() || !frame.byId.get(signal.clause)?.text.includes(signal.quote)) throw Error("Invalid passage")
    return { ...frameLink(frame, signal.clause), ...signal }
  })
  const protection = evidence.filter(item => item.kind === "protection")
  const exposures = evidence.filter(item => item.kind === "exposure")
  const terms = evidence.filter(item => item.days !== undefined)
  const conflict = protection.some(item => exposures.some(other => item.aspect === other.aspect)) ||
    new Set(terms.map(item => item.clock + "-" + item.days)).size > 1
  const coverage = conflict ? "conflict" : exposures.length ? "exposed" : protection.length ? "protected"
    : evidence.length ? "partial" : "missing"
  return { coverage, evidence }
}

// Compare one invoice term at a time. A different trigger, qualification or
// day-count convention makes a numerical ranking unsafe.
function deadline(before: ScenarioEvidence[], after: ScenarioEvidence[], role: ScenarioRole): Outcome | undefined {
  const earlier = before.filter(value => value.days !== undefined)
  const current = after.filter(value => value.days !== undefined)
  if (earlier.length !== 1 || current.length !== 1) return
  const [a] = earlier, [b] = current
  const template = (s: ScenarioEvidence) => s.quote.toLowerCase().replace(/\d+/u, "#").replace(/\s+/gu, " ")
  if (a.clock !== b.clock || template(a) !== template(b) || a.days === b.days) return
  const longer = b.days! > a.days!
  return { change: longer === (role === "supplier") ? "weaker" : "stronger", reason: longer ? "longer" : "shorter" }
}

function outcome(before: ScenarioReading, after: ScenarioReading, role: ScenarioRole, touched: boolean, linked: boolean): Outcome {
  const was = before.coverage, now = after.coverage
  if (now === "conflict") return { change: "review", reason: "conflict" }
  if (!touched) return now === "protected" ? { change: "steady", reason: "unchanged" } : { change: "remaining", reason: "gap" }
  const has = (entry: ScenarioEvidence, group: ScenarioReading) =>
    group.evidence.some(item => item.kind === entry.kind && item.aspect === entry.aspect)
  if (after.evidence.some(item => item.kind === "exposure" && !has(item, before))) return { change: "new", reason: "adverse" }
  if (was === "conflict") return { change: "review", reason: "wording" }
  const lost = before.evidence.filter(item => item.kind === "protection" && !has(item, after))
  if (lost.length) {
    const unclear = after.evidence.some(item => item.kind === "mention" &&
      lost.some(old => old.clause === item.clause || item.aspect && item.aspect === old.aspect))
    return unclear ? { change: "review", reason: "wording" } : { change: "weaker", reason: "lost" }
  }
  const term = deadline(before.evidence, after.evidence, role)
  if (term?.change === "weaker") return term
  if (linked) return { change: "review", reason: "linked" }
  const unclear = (entry: ScenarioEvidence) => entry.kind === "mention" && !entry.days
  const context = (group: ScenarioReading) => group.evidence.filter(unclear).map(item => item.quote).sort()
  if (JSON.stringify(context(before)) !== JSON.stringify(context(after))) return { change: "review", reason: "wording" }
  if (now === "exposed") return { change: "remaining", reason: "adverse" }
  if (was === "exposed") {
    const replaced = before.evidence.filter(item => item.kind === "exposure")
      .every(item => after.evidence.some(next => next.kind === "protection" && next.aspect === item.aspect))
    return replaced ? { change: "resolved", reason: "added" } : { change: "review", reason: "removed" }
  }
  if (term) return term
  if (now === "protected" && after.evidence.some(item => item.kind === "protection" && !has(item, before))) {
    return { change: "stronger", reason: "added" }
  }
  return { change: "review", reason: "wording" }
}

function evidenceIds(...readings: ScenarioReading[]) {
  return new Set(readings.flatMap(reading => reading.evidence.map(item => item.clause)))
}

export function compareScenarios(basis: ConfirmedDraft, saved: ConfirmedDraft, settings: ScenarioSettings,
  evaluate = scenarioSignals): ScenarioReport {
  if (basis.revision !== settings.baseline || basis.revision > saved.revision) throw Error("Invalid comparison")
  const initial = basis.revision === saved.revision
  const current = scenarioFrame(saved)
  const reference = initial ? current : scenarioFrame(basis)
  const changed = scenarioEdits(reference, current)
  const unmatched = new Set(changed)
  const { role, baseline } = settings
  const findings = includedScenarios(settings).map((id): ScenarioFinding => {
    try {
      const after = reading(current, id, role, evaluate)
      if (initial) return { id, after, paths: [], change: "initial", reason: "first" }
      const before = reading(reference, id, role, evaluate)
      const ids = evidenceIds(before, after)
      const paths = [reference, current].flatMap(frame => impactPaths(frame, ids, changed))
      for (const [source] of paths) unmatched.delete(source.clause)
      const result = outcome(before, after, role, paths.length > 0, paths.some(path => path.length > 1))
      if (settings.answers[id] !== "yes") {
        return { id, before, after, paths, change: "unverified", tentative: paths.length ? result.change : undefined, reason: paths.length ? result.reason : "unknown" }
      }
      return { id, before, after, paths, ...result }
    } catch {
      return { id, change: "failed", reason: "failure", paths: [] }
    }
  })
  return { revision: saved.revision, baseline, role, findings,
    unmatched: [...unmatched].map(id => frameLink(current.byId.has(id) ? current : reference, id)) }
}

// A manual check keeps its old evidence. Inspect only changed passages for
// newly relevant topics and follow old and new links for existing findings.
export function affectedScenarios(checked: ConfirmedDraft, saved: ConfirmedDraft, report: ScenarioReport) {
  if (checked.revision === saved.revision) return []
  const old = scenarioFrame(checked), current = scenarioFrame(saved)
  const edits = scenarioEdits(old, current)
  if (!edits.size) return []
  const passages = current.passages.filter(item => edits.has(item.clause))
  return report.findings.filter(item => {
    if (!item.after) return true
    const ids = evidenceIds(item.after)
    return impactPaths(old, ids, edits).length || impactPaths(current, ids, edits).length ||
      scenarioSignals(item.id, report.role, passages).length
  }).map(item => item.id)
}
