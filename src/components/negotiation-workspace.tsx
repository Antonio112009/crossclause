// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ArrowLeft, ArrowRight, ArrowUpRight, FileCheck2, FileUp, GitCompareArrows, LockKeyhole } from "lucide-react"
import { Button } from "./ui/button"
import { NegotiationHistory } from "./negotiation-history"
import { NegotiationReview } from "./negotiation-review"
import { contractLink } from "@/lib/contract-links"
import { compareReturn } from "@/lib/negotiation-diff"
import { incomingLimit, type NegotiationProps, type ReturnChange } from "@/lib/negotiation"

type FileResult = Awaited<ReturnType<typeof import("@/lib/negotiation-file").readReturnFile>>
type FileIssue = "invalid" | "unsupported" | "size" | "empty"

export function NegotiationWorkspace(props: NegotiationProps) {
  const { title, href, initial, loadBase } = props
  const t = useTranslations("negotiation")
  const locale = useLocale()
  const [base, setBase] = useState(initial)
  const [sent, setSent] = useState(String(initial.sent))
  const [mode, setMode] = useState("full")
  const [target, setTarget] = useState("")
  const [text, setText] = useState("")
  const [source, setSource] = useState("")
  const [fileName, setFileName] = useState("")
  const [issue, setIssue] = useState<FileIssue>()
  const [warnings, setWarnings] = useState<FileResult["warnings"]>([])
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState<"file" | "version">()
  const [changes, setChanges] = useState<ReturnChange[]>()
  const [ledger, setLedger] = useState(props.history.initial)
  const [busy, setBusy] = useState(false)
  const [refreshError, setRefreshError] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const lock = useRef(false)
  const changed = sent !== String(base.sent)
  const ready = !changed && !failed && text.trim().length > 0 && text.length <= incomingLimit &&
    (mode === "full" || !!target)
  const dirty = !!text || !!changes || !!source

  useEffect(() => {
    if (!dirty) return
    function confirmExit(event: BeforeUnloadEvent) { event.preventDefault() }
    window.addEventListener("beforeunload", confirmExit)
    return () => window.removeEventListener("beforeunload", confirmExit)
  }, [dirty])

  async function switchVersion() {
    if (lock.current) return
    lock.current = true
    setPending("version")
    try {
      const result = await loadBase(Number(sent)).catch(() => null)
      setFailed(!result)
      if (result) {
        setBase(result)
        setSent(String(result.sent))
        setTarget("")
      }
    } finally {
      setPending(undefined)
      lock.current = false
    }
  }

  async function extract(file: File) {
    if (lock.current || text && !window.confirm(t("replaceText"))) return
    lock.current = true
    setPending("file")
    setIssue(undefined)
    try {
      const { readReturnFile } = await import("@/lib/negotiation-file")
      const result = await readReturnFile(file)
      setText(result.text)
      setFileName(file.name)
      setWarnings(result.warnings)
    } catch (error) {
      const code = error instanceof Error ? error.message : ""
      setIssue(code === "size" || code === "unsupported" || code === "empty" ? code : "invalid")
    } finally {
      setPending(undefined)
      lock.current = false
    }
  }

  function show(result?: ReturnChange[]) {
    setChanges(result)
    requestAnimationFrame(() => heading.current?.focus())
  }

  async function refresh() {
    const data = await props.history.refresh().catch(() => null)
    setRefreshError(!data)
    // Discard private previews and advice whenever we lose confirmation of
    // the current versions, including after a successful write.
    setLedger(previous => data ?? { ...previous })
  }
  const access = { ledger, history: props.history, refresh, busy, setBusy }

  return <main className="neg-workspace">
    <header className="neg-mast">
      <div className="neg-line">
        <a className="neg-link" href={href}><ArrowLeft aria-hidden="true" />{t("back")}</a>
        <span className="neg-document" dir="auto">{title}</span>
      </div>
      <span className="neg-line neg-small"><LockKeyhole aria-hidden="true" />{t("private")}</span>
    </header>
    <div className="neg-page">
      <div className="neg-title">
        <h1 tabIndex={-1} ref={heading}>{t("title")}</h1>
        {changes && <Button type="button" variant="outline" disabled={busy} data-neg-reset="" onClick={() => {
          if (!changes.length || window.confirm(t("resetConfirm"))) show()
        }}><ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("editSource")}</Button>}
      </div>
      <NegotiationHistory access={access} href={href} />
      {refreshError && <p role="alert">{t("rounds.refreshError")}</p>}
      {changes ? <NegotiationReview {...props} access={access}
        base={mode === "extract" ? { ...base, clauses: base.clauses.filter(item => item.clause === target) } : base} changes={changes} source={source.trim()} />
        : <fieldset className="neg-intake" disabled={!!pending}>
          <section className="neg-sheet neg-stack">
            <h2><FileCheck2 aria-hidden="true" />{t("baseline")}</h2>
            <p className="neg-small">{t("versionHelp", { revision: base.revision })}</p>
            <div className="neg-line">
              <label className="neg-field neg-grow">{t("sentVersion")}
                <input type="number" data-neg-sent="" min={1} step={1} max={base.revision}
                  value={sent} onChange={event => { setSent(event.target.value); setFailed(false) }} />
              </label>
              <Button type="button" data-neg-load="" variant="outline" disabled={!/^\d+$/.test(sent) || +sent < 1 || +sent > base.revision}
                onClick={() => void switchVersion()}>{t(pending === "version" ? "loading" : "load")}</Button>
            </div>
            {failed ? <p role="alert">{t("loadFailure")}</p>
              : changed ? <p role="status">{t("loadFirst")}</p>
              : <div className="neg-stack neg-revision">
                <a className="neg-link" target="_blank" rel="noopener noreferrer" href={contractLink(href, { revision: base.sent })}>
                  {t("openRevision", { sent: base.sent })}<ArrowUpRight aria-hidden="true" />
                </a>
                <p className="neg-small">{t("saved", { count: base.clauses.length,
                  date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(base.savedAt)) })}</p>
              </div>}
            <label className="neg-field">{t("source")}
              <input data-neg-round="" type="text" autoComplete="off" spellCheck={false} maxLength={400} value={source}
                onChange={event => setSource(event.target.value)} placeholder={t("sourceExample")} />
            </label>
            <p className="neg-small">{t("privacy")}</p>
          </section>
          <section className="neg-sheet neg-stack">
            <h2><FileUp aria-hidden="true" />{t("returned")}</h2>
            <div className="neg-drop" onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault()
              if (event.dataTransfer.files.length === 1) void extract(event.dataTransfer.files[0])
              else setIssue("unsupported")
            }}>
              <input type="file" hidden ref={fileInput} data-neg-file="" accept=".docx,.txt,.pdf" aria-label={t("choose")}
                onChange={event => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ""
                  if (file) void extract(file)
                }} />
              <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
                <FileUp data-icon="inline-start" aria-hidden="true" />{t("choose")}
              </Button>
              <span className="neg-small" role="status">
                {pending === "file" ? t("reading") : fileName ? <bdi>{fileName}</bdi> : t("formats")}
              </span>
            </div>
            {issue && <p role="alert" data-neg-error={issue}>{t(`fileError.${issue}`)}</p>}
            {warnings.map(key => <p key={key} role="status" className="neg-warning" data-neg-warning={key}>{t(`warnings.${key}`)}</p>)}
            <div className="neg-pair">
              <label className="neg-field">{t("scope")}
                <select data-neg-mode="" value={mode} onChange={event => setMode(event.target.value)}>
                  <option value="full">{t("full")}</option>
                  <option value="extract">{t("extract")}</option>
                </select>
              </label>
              {mode === "extract" && <label className="neg-field">{t("target")}
                <select data-neg-target="" value={target} onChange={event => setTarget(event.target.value)}>
                  <option value="">{t("pick")}</option>
                  {base.clauses.map(item => <option key={item.id} value={item.clause}>{item.clause}. {item.heading}</option>)}
                </select>
              </label>}
            </div>
            <label className="neg-field">{t("incoming")}
              <textarea data-neg-text="" spellCheck={false} rows={8} dir="auto" autoComplete="off"
                placeholder={t("paste")} value={text} onChange={event => {
                  setIssue(undefined)
                  setText(event.target.value)
                  if (!event.target.value) { setFileName(""); setWarnings([]) }
                }} />
            </label>
            <p className="neg-small">{t(mode === "full" ? "check" : "partial")}</p>
            {text.length > incomingLimit && <p role="alert">{t("fileError.size")}</p>}
            <div className="neg-actions">
              <span className="neg-small neg-line"><GitCompareArrows aria-hidden="true" />{t("local")}</span>
              <Button size="lg" type="button" data-neg-compare="" disabled={!ready || !!issue}
                onClick={() => show(compareReturn(base.clauses, text, mode === "extract" ? target : undefined))}>
                {t("compare")}<ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            </div>
          </section>
        </fieldset>}
    </div>
  </main>
}
