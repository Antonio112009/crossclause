// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { excerpt, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { compareIntegrityFindings, integrityFindingMessage } from "@/lib/draft-integrity"
import type { StarterTemplate } from "@/lib/starter-templates"
import { previewHistoricalUndo } from "@/lib/historical-undo"
import { ApplyUndoForm } from "./apply-undo-form"

function ClauseText({ draft, clause }: { draft: OrderedDraft; clause: ClauseId }) {
  const t = useTranslations("versionUndo")
  const checkText = useTranslations("draftCheck")
  const body = draft.clauses[clause]
  return <p>{body ? excerpt(body, clauseOutline(draft)) || checkText("emptyClause") : t("clauseAbsent")}</p>
}

function IntegrityImpact({ current, proposed, starter }: {
  current: OrderedDraft; proposed: OrderedDraft; starter: StarterTemplate | null | undefined
}) {
  const t = useTranslations("versionUndo.integrity")
  const findingText = useTranslations("integrityFindings")
  const findingLabel = (finding: { id: string; label: string }) => {
    const { kind, ...values } = integrityFindingMessage(finding)
    return findingText(`${kind}.label`, values)
  }
  const { introduced, cleared, changed } = compareIntegrityFindings(current, proposed, starter)
  return <section aria-labelledby="historical-integrity-title">
    <h3 id="historical-integrity-title">{t("title")}</h3>
    {introduced.length || cleared.length || changed.length ? <ul className="organisation-list">
      {introduced.map(item => <li key={item.id}>{t("introduced", { finding: findingLabel(item), heading: item.heading })}</li>)}
      {cleared.map(item => <li key={item.id}>{t("cleared", { finding: findingLabel(item), heading: item.heading })}</li>)}
      {changed.map(item => <li key={item.after.id}>{t(`changed.${item.after.kind}`, {
        heading: item.after.heading, before: item.before.count, after: item.after.count,
      })}</li>)}
    </ul> : <p>{t("unchanged")}</p>}
  </section>
}

export function UndoPreview({ revision, previous, changed, current, currentRevision, starter, action }: {
  revision: number; previous: OrderedDraft; changed: OrderedDraft; current: OrderedDraft; currentRevision: number
  starter: StarterTemplate | null | undefined
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("versionUndo")
  const checkText = useTranslations("draftCheck")
  const compareText = useTranslations("versionCompare")
  const preview = previewHistoricalUndo(previous, changed, current)
  const titles = { ...previous.clauses, ...changed.clauses, ...current.clauses }
  return <section className="workspace-projects snapshot-comparison" aria-labelledby="historical-undo-title">
    <h2 id="historical-undo-title">{t("title", { revision })}</h2>
    <p>{t("basedOn", { revision: currentRevision })}</p>
    {preview.status === "empty" && <p>{t("noClauses")}</p>}
    {preview.status === "conflict" && <>
      <p>{t("conflict")}</p>
      {preview.orderConflict && <p>{t("orderConflict")}</p>}
      {preview.variables.map(field => <details key={field.id} open>
        <summary>{t("variable", { name: field.saved.name })}</summary>
        <div className="snapshot-text">
          <div><h3>{t("before", { revision })}</h3><p>{field.mine.value}</p></div>
          <div><h3>{compareText("revision", { revision })}</h3><p>{field.base?.value}</p></div>
          <div><h3>{t("current", { revision: currentRevision })}</h3><p>{field.saved.value}</p></div>
        </div>
      </details>)}
      {preview.clauses.map(clause => <details key={clause} open>
        <summary>{targetTitle(clause, titles)}</summary>
        <div className="snapshot-text">
          <div><h3>{t("before", { revision })}</h3><ClauseText draft={previous} clause={clause} /></div>
          <div><h3>{compareText("revision", { revision })}</h3><ClauseText draft={changed} clause={clause} /></div>
          <div><h3>{t("current", { revision: currentRevision })}</h3><ClauseText draft={current} clause={clause} /></div>
        </div>
      </details>)}
    </>}
    {preview.status === "dependencies" && <>
      <p>{t("dependencies")}</p>
      <ul className="organisation-list">
        {preview.dependencies.map(({ clause, target }) => <li key={clause + ":" + target}>
          {targetTitle(clause, titles)} → {targetTitle(target, titles)}
        </li>)}
      </ul>
    </>}
    {preview.status === "ready" && (preview.changes.length ? preview.changes.map(change => <details key={change.id} open>
      <summary>{change.title} <span>{change.kinds.map(kind => compareText(`kinds.${kind}`)).join(", ")}</span></summary>
      <div className="snapshot-text">
        {change.previous && <div><h3>{t("currentClause", { number: change.previous.number })}</h3><p>{change.previous.text || checkText("emptyClause")}</p></div>}
        {change.current && <div><h3>{t("proposedClause", { number: change.current.number })}</h3><p>{change.current.text || checkText("emptyClause")}</p></div>}
      </div>
    </details>) : <p>{t("unchanged")}</p>)}
    {preview.status === "ready" && preview.changes.length > 0 && <>
      <IntegrityImpact current={current} proposed={preview.draft} starter={starter} />
      <ApplyUndoForm action={action} />
    </>}
  </section>
}
