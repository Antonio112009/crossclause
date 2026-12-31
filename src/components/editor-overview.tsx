// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useMemo, useRef, useState, type RefObject } from "react"
import { ArrowUpRight, ClipboardList, FileSearch, X } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ChatAction } from "@/components/chat-tools"
import type { ClauseId } from "@/lib/contract"
import type { ConfirmedDraft } from "@/lib/draft-save"
import { checkDraftIntegrity } from "@/lib/draft-integrity"
import "./editor-overview.css"

const destinations = new Set(["checks", "questions", "changes", "notes", "proposals", "tests", "scenarios", "experience", "chat"])

export function EditorOverview({ saved, unsaved, title, questions, notices, actions, triggerRef, openClause }: {
  saved: ConfirmedDraft
  unsaved: boolean
  title: string
  questions?: string
  notices: { label: string; count: number }[]
  actions: ChatAction[]
  triggerRef: RefObject<HTMLButtonElement | null>
  openClause?: (clause: ClauseId) => void
}) {
  const t = useTranslations("editorOverview")
  const check = useTranslations("draftCheck")
  const format = useFormatter()
  const heading = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const report = useMemo(() => open ? checkDraftIntegrity(saved.draft) : null, [open, saved.draft])
  const links = actions.filter(action => destinations.has(action.id))
  const hints = [...new Set(links.flatMap(action => action.disabled && action.hint ? [action.hint] : []))]
  const alerts = notices.filter(notice => notice.count > 0)

  return <>
    <Button ref={triggerRef} type="button" size="sm" variant="outline" className="editor-overview-trigger"
      aria-label={t("title")} title={t("title")} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setOpen(true); dialog.current?.showModal() }}>
      <ClipboardList data-icon="inline-start" aria-hidden="true" /><span>{t("trigger")}</span>
    </Button>
    <dialog ref={dialog} className="snapshot-dialog editor-overview" aria-labelledby={heading}
      onClose={event => { if (!event.currentTarget.open) setOpen(false) }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>{t("title")}</h2>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("close")} onClick={() => dialog.current?.close()}>
          <X aria-hidden="true" />
        </Button>
      </header>
      {report && <div className="editor-overview-body">
        <section className="editor-overview-document">
          <h3>{title}</h3>
          <p>{t("revision", { revision: saved.revision })} · {t("clauses", { count: report.coveredClauses })}
            {saved.savedAt && <> · <time dateTime={saved.savedAt}>
              {format.dateTime(new Date(saved.savedAt), { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC
            </time></>}</p>
          {unsaved && <strong role="status">{t("unsaved")}</strong>}
          <dl>
            <div><dt>{check("law")}</dt><dd>{saved.governingLaw ?? check("lawPending")}</dd></div>
            <div><dt>{t("role")}</dt><dd>{saved.briefRole ?? t("unknown")}</dd></div>
          </dl>
        </section>
        {(questions || alerts.length > 0) && <section>
          <h3>{t("updates")}</h3>
          <ul className="editor-overview-updates">
            {questions && <li>{questions}</li>}
            {alerts.map(notice => <li key={notice.label}>{notice.label}</li>)}
          </ul>
        </section>}
        <section>
          <h3><FileSearch size={17} aria-hidden="true" />{t("structure")}</h3>
          {report.findings.length ? <details key={saved.revision}>
            <summary>{t("findings", { count: report.findings.length })}</summary>
            <ul>{report.findings.map(finding => <li key={finding.clause + finding.kind}>
              <span>{finding.kind === "broken-reference" ? check("brokenReference", { count: finding.count })
                : finding.kind === "unfilled-field" ? check("unfilledField", { count: finding.count })
                : finding.kind === "repeated-number" ? check("repeatedNumber", { number: finding.numbering.number })
                : check("emptyClause")}</span>
              {openClause && !unsaved ? <button type="button" onClick={() => {
                dialog.current?.close()
                openClause(finding.clause)
              }}>{finding.heading}<ArrowUpRight size={14} aria-hidden="true" /></button> : <span>{finding.heading}</span>}
            </li>)}</ul>
          </details> : <p>{check("noFindings")}</p>}
          <p className="editor-overview-scope">{t("scope")}</p>
        </section>
        {links.length > 0 && <section>
          <h3>{t("actions")}</h3>
          <div className="editor-overview-links">
            {links.map(({ id, icon: Icon, label, disabled, hint, run }) => <Button key={id} type="button" variant="outline"
              disabled={disabled} aria-describedby={disabled && hint ? heading + hints.indexOf(hint) : undefined}
              onClick={() => { dialog.current?.close(); run() }}>
              <Icon aria-hidden="true" data-icon="inline-start" />{label}
            </Button>)}
          </div>
          {hints.map((hint, index) => <p className="editor-overview-scope" key={hint} id={heading + index}>{hint}</p>)}
        </section>}
      </div>}
    </dialog>
  </>
}
