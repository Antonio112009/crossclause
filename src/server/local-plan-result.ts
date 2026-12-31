// SPDX-License-Identifier: AGPL-3.0-only
import { createTranslator } from "next-intl"
import english from "../i18n/messages/en-GB.json" with { type: "json" }
import russian from "../i18n/messages/ru.json" with { type: "json" }
import type { ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import type { OrderedDraft } from "../lib/contract.ts"
import type { ChatPassage } from "../lib/document-conversation.ts"
import { checkDraftIntegrity } from "../lib/draft-integrity.ts"
import { compareScenarios, initialScenarios } from "../lib/scenario-regression.ts"
import { scenarioCatalogue } from "../lib/scenario-catalogue.ts"

export function localPlanResult(draft: OrderedDraft, { revision, role, locale }: ReviewPlanRequest, kind: "integrity" | "scenarios") {
  const t = createTranslator({ locale, messages: locale === "ru" ? russian : english })
  const passages: ChatPassage[] = []
  function cite(clause: ChatPassage["clause"], title: string) {
    if (passages.length < 8 && !passages.some(item => item.clause === clause)) {
      passages.push({ revision, clause, label: Array.from(title).slice(0, 80).join("") })
    }
  }
  if (kind === "integrity") {
    const { coveredClauses: checked, findings } = checkDraftIntegrity(draft)
    const attention = findings.length
    const lines = [t("reviewPlan.structure", { clauses: checked, count: attention })]
    for (const item of findings.slice(0, 8)) {
      cite(item.clause, item.heading)
      lines.push(Array.from(item.heading).slice(0, 120).join("") + " · " + t(`integrityFindings.${item.kind}.label`, {
        count: "count" in item ? item.count : 1,
        number: item.kind === "repeated-number" ? item.numbering.number : "",
      }))
    }
    if (attention > 8) lines.push(t("reviewPlan.more", { count: 8 }))
    return { local: { checked, attention }, passages, answer: lines.join("\n") }
  }
  const saved = { draft, revision }
  const catalogue = scenarioCatalogue(locale, role)
  const { findings } = compareScenarios(saved, saved, { ...initialScenarios(revision), baseline: revision, role })
  const priority = { conflict: 0, exposed: 1, partial: 2, protected: 3, missing: 4 }
  const checked = findings.length
  const attention = findings.filter(f => f.after && priority[f.after.coverage] < 2).length
  const lines = [t("reviewPlan.coverage", { checked, count: attention }), t("reviewPlan.unconfirmed")]
  for (const { id, after } of findings.sort((a, b) => priority[a.after!.coverage] - priority[b.after!.coverage])) {
    if (!after) throw Error("Scenario check failed")
    const scenario = catalogue.find(item => item.id === id)!
    const evidence = after.evidence.find(signal => signal.kind === "exposure") ?? after.evidence[0]
    if (evidence) cite(evidence.clause, evidence.label)
    lines.push(scenario.title + " · " + t(`scenarioLibrary.coverage.${after.coverage}`) +
      (evidence ? " · " + Array.from(evidence.label).slice(0, 60).join("") : "") +
      (priority[after.coverage] < 2 ? "\n" + scenario.risk : ""))
  }
  return { local: { checked, attention }, passages, answer: lines.join("\n") }
}
