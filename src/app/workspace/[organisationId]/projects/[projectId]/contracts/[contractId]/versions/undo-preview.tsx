// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "@/lib/clause-hierarchy"
import { excerpt, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { compareIntegrityFindings } from "@/lib/draft-integrity"
import type { StarterTemplate } from "@/lib/starter-templates"
import { previewHistoricalUndo } from "@/lib/historical-undo"
import { ApplyUndoForm } from "./apply-undo-form"

function ClauseText({ draft, clause }: { draft: OrderedDraft; clause: ClauseId }) {
  const body = draft.clauses[clause]
  return <p>{body ? excerpt(body, clauseOutline(draft)) || "Empty clause" : "Clause absent"}</p>
}

function IntegrityImpact({ current, proposed, starter }: {
  current: OrderedDraft; proposed: OrderedDraft; starter: StarterTemplate | null | undefined
}) {
  const { introduced, cleared, changed } = compareIntegrityFindings(current, proposed, starter)
  return <section aria-labelledby="historical-integrity-title">
    <h3 id="historical-integrity-title">Integrity impact</h3>
    {introduced.length || cleared.length || changed.length ? <ul className="organisation-list">
      {introduced.map(item => <li key={item.id}>New finding · {item.label} · {item.heading}</li>)}
      {cleared.map(item => <li key={item.id}>Cleared finding · {item.label} · {item.heading}</li>)}
      {changed.map(item => <li key={item.after.id}>{item.after.kind === "unfilled-field"
        ? "Would change unfilled drafting fields" : item.after.kind === "repeated-number"
          ? "Would change repeated clause numbers" : "Would change unresolved destinations"} · {item.after.heading}
        {" · "}{item.before.count} before, {item.after.count} proposed</li>)}
    </ul> : <p>No structural findings would change.</p>}
  </section>
}

export function UndoPreview({ revision, previous, changed, current, currentRevision, starter, action }: {
  revision: number; previous: OrderedDraft; changed: OrderedDraft; current: OrderedDraft; currentRevision: number
  starter: StarterTemplate | null | undefined
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const preview = previewHistoricalUndo(previous, changed, current)
  const titles = { ...previous.clauses, ...changed.clauses, ...current.clauses }
  return <section className="workspace-projects snapshot-comparison" aria-labelledby="historical-undo-title">
    <h2 id="historical-undo-title">Preview undo of revision {revision}</h2>
    <p>Based on saved revision {currentRevision}</p>
    {preview.status === "empty" && <p>Reversing this revision would leave the draft without clauses.</p>}
    {preview.status === "conflict" && <>
      <p>Review the conflicting changes manually.</p>
      {preview.orderConflict && <p>The clause order changed again after this revision.</p>}
      {preview.variables.map(field => <details key={field.id} open>
        <summary>Variable · {field.saved.name}</summary>
        <div className="snapshot-text">
          <div><h3>Before revision {revision}</h3><p>{field.mine.value}</p></div>
          <div><h3>Revision {revision}</h3><p>{field.base?.value}</p></div>
          <div><h3>Current revision {currentRevision}</h3><p>{field.saved.value}</p></div>
        </div>
      </details>)}
      {preview.clauses.map(clause => <details key={clause} open>
        <summary>{targetTitle(clause, titles)}</summary>
        <div className="snapshot-text">
          <div><h3>Before revision {revision}</h3><ClauseText draft={previous} clause={clause} /></div>
          <div><h3>Revision {revision}</h3><ClauseText draft={changed} clause={clause} /></div>
          <div><h3>Current revision {currentRevision}</h3><ClauseText draft={current} clause={clause} /></div>
        </div>
      </details>)}
    </>}
    {preview.status === "dependencies" && <>
      <p>Review the references that would lose their targets.</p>
      <ul className="organisation-list">
        {preview.dependencies.map(({ clause, target }) => <li key={clause + ":" + target}>
          {targetTitle(clause, titles)} → {targetTitle(target, titles)}
        </li>)}
      </ul>
    </>}
    {preview.status === "ready" && (preview.changes.length ? preview.changes.map(change => <details key={change.id} open>
      <summary>{change.title} <span>{change.kinds.join(", ")}</span></summary>
      <div className="snapshot-text">
        {change.previous && <div><h3>Current clause {change.previous.number}</h3><p>{change.previous.text || "Empty clause"}</p></div>}
        {change.current && <div><h3>Proposed clause {change.current.number}</h3><p>{change.current.text || "Empty clause"}</p></div>}
      </div>
    </details>) : <p>The current draft already contains the earlier wording.</p>)}
    {preview.status === "ready" && preview.changes.length > 0 && <>
      <IntegrityImpact current={current} proposed={preview.draft} starter={starter} />
      <ApplyUndoForm action={action} />
    </>}
  </section>
}
