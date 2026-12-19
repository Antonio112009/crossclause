// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "@/lib/clause-hierarchy"
import { useRef, useState } from "react"
import { X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { InspectorPassage } from "@/components/inspector-passage"
import { targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { reconcileDraft, type DraftSide } from "@/lib/draft-merge"

const sides = ["mine", "saved"] as const
const labels = { mine: "My version", saved: "Saved version" }

export function DraftConflict({ base, mine, saved, revision, apply }: {
  base: OrderedDraft
  mine: OrderedDraft
  saved: OrderedDraft
  revision: number
  apply: (draft: OrderedDraft) => void
}) {
  const t = useTranslations("draftConflict")
  const dialog = useRef<HTMLDialogElement>(null)
  const [clauses, setClauses] = useState<Partial<Record<ClauseId, DraftSide>>>({})
  const [order, setOrder] = useState<DraftSide>()
  const [variables, setVariables] = useState<Partial<Record<string, DraftSide>>>({})
  const plan = reconcileDraft(base, mine, saved, { clauses, order, variables })
  const alternatives = { mine, saved }

  function show() {
    setClauses({})
    setOrder(undefined)
    setVariables({})
    dialog.current?.showModal()
  }

  function finish() {
    if (!plan.draft) return
    dialog.current?.close()
    apply(plan.draft)
  }

  return <>
    <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={show}>Compare changes</Button>
    <dialog className="snapshot-dialog draft-conflict-dialog" aria-labelledby="draft-conflict-title" ref={dialog}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id="draft-conflict-title">Compare draft changes</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close comparison" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <div className="snapshot-body">
        <p>Compare your edits with saved revision {revision}. Changes that do not conflict will be kept.</p>
        {plan.orderConflict && <fieldset className="draft-conflict-field">
          <legend>Clause order</legend>
          <div className="draft-conflict-choices">
            {sides.map(side => <div key={side} className="draft-conflict-choice" data-chosen={order === side}>
              <label><input type="radio" name="draft-order" checked={order === side} onChange={() => setOrder(side)} />{labels[side]}</label>
              <ul>{[...clauseOutline(alternatives[side]).values()].map(({ id, number, depth }) =>
                <li key={id} style={depth ? { marginInlineStart: Math.min(depth, 4) * 10 } : undefined}>
                  {number}. {targetTitle(id, alternatives[side].clauses)}
                </li>)}</ul>
            </div>)}
          </div>
        </fieldset>}
        {plan.variableConflicts.map(field => <fieldset key={field.id} className="draft-conflict-field">
          <legend>Variable · {field.mine.name}</legend>
          <div className="draft-conflict-choices">
            {sides.map(side => <div key={side} className="draft-conflict-choice" data-chosen={variables[field.id] === side}>
              <label><input type="radio" name={"variable-" + field.id} checked={variables[field.id] === side}
                onChange={() => setVariables(previous => ({ ...previous, [field.id]: side }))} />{labels[side]}</label>
              <p>{field[side].value}</p>
            </div>)}
          </div>
        </fieldset>)}
        {plan.conflicts.map(id => {
          const members = plan.mergeGroups.get(id)
          const heading = targetTitle(id, { ...base.clauses, ...saved.clauses, ...mine.clauses })
          return <fieldset key={id} className="draft-conflict-field">
            <legend>{members ? t("merged", { title: heading }) : heading}</legend>
            {members && <p>{t("chooseTogether")}</p>}
            <div className="draft-conflict-choices">
              {sides.map(side => {
                const { clauses: content } = alternatives[side]
                return <div key={side} className="draft-conflict-choice" data-chosen={clauses[id] === side}>
                  <label><input type="radio" name={id} checked={clauses[id] === side}
                    onChange={() => setClauses(previous => ({ ...previous, [id]: side }))} />{labels[side]}</label>
                  {(members ?? [id]).map(member => {
                    const body = members ? content[member] : plan.variants[member]?.[side] ?? content[member]
                    return <div key={member}>
                      {members && <h4 className="mt-3 font-semibold">{targetTitle(member, body ? content : base.clauses)}</h4>}
                      {body ? <InspectorPassage order={clauseOutline(alternatives[side])} body={body} /> : <p className="passage">{t("removed")}</p>}
                    </div>
                  })}
                </div>
              })}
            </div>
          </fieldset>
        })}
        {!plan.draft && !plan.conflicts.some(id => !clauses[id]) && (!plan.orderConflict || order) &&
          !plan.variableConflicts.some(field => !variables[field.id]) &&
          <p role="status">These changes remove every clause. Keep a clause or close the comparison and add one.</p>}
        <div className="draft-conflict-actions">
          <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button type="button" disabled={!plan.draft} onClick={finish}>Apply resolution</Button>
        </div>
      </div>
    </dialog>
  </>
}
