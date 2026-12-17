// SPDX-License-Identifier: AGPL-3.0-only
import { excerpt, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { previewHistoricalUndo } from "@/lib/historical-undo"
import { ApplyUndoForm } from "./apply-undo-form"

function ClauseText({ draft, clause }: { draft: OrderedDraft; clause: ClauseId }) {
  const body = draft.clauses[clause]
  return <p>{body ? excerpt(body, draft.order) || "Empty clause" : "Clause absent"}</p>
}

export function UndoPreview({ revision, previous, changed, current, currentRevision, action }: {
  revision: number; previous: OrderedDraft; changed: OrderedDraft; current: OrderedDraft; currentRevision: number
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
    {preview.status === "ready" && preview.changes.length > 0 && <ApplyUndoForm action={action} />}
  </section>
}
