// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { ArrowUpRight, FileUp, Plus, Save } from "lucide-react"
import { Button } from "./ui/button"
import { contractLink } from "@/lib/contract-links"
import {
  dealTextLimit, type DealBase, type DealInput, type DealPriority, type DealProps,
  type DealStanding, type DealVersion,
} from "@/lib/deal-consistency"
import type { ReturnWarning } from "@/lib/negotiation-file"

export type Evidence = {
  input: DealInput
  label: string
  author: string
  date: string
  wording: string
  version?: DealVersion
}

export function outdated(source: Evidence, base: DealBase) {
  const input = source.input
  if (input.kind === "record") return !base.records.some(record => record.id === input.id && record.head === input.head)
  if (input.kind === "round") return base.latest !== input.latest ||
    !base.terms.some(term => term.number === input.number && term.clauseId === input.clauseId && term.agreed === source.wording)
  return false
}

type Props = {
  base: DealBase
  version: DealProps["version"]
  href: string
  original?: Evidence
  editing: boolean
  busy: boolean
  remaining: number
  change: () => void
  reset: () => void
  submit: (source: Evidence) => void
}

const kinds = ["proposal", "correspondence", "record", "round", "prior", "agreement"] as const
const standings = ["unknown", "proposed", "agreed", "example"] as const
const priorities = ["unknown", "contract", "source"] as const
type FileIssue = "invalid" | "unsupported" | "size" | "empty"

function revisionText(version: DealVersion, clause: string) {
  const selected = version.clauses.filter(item => !clause || item.clause === clause)
  if (!selected.some(item => item.text.trim())) return ""
  return selected.map(item => item.clause + ". " + item.heading + "\n" + item.text).join("\n\n")
}

export function DealSource({ base, href, version, original, editing, busy, remaining, change, reset, submit }: Props) {
  const t = useTranslations("deal")
  const files = useTranslations("negotiation")
  const existing = original?.input
  const record = existing?.kind === "record" ? existing : undefined
  const round = existing?.kind === "round" ? existing : undefined
  const [kind, setKind] = useState<DealInput["kind"]>(existing?.kind ?? "proposal")
  const [standing, setStanding] = useState<DealStanding>(existing?.standing ?? "proposed")
  const [priority, setPriority] = useState<DealPriority>(existing?.priority ?? "unknown")
  const [text, setText] = useState(existing && "text" in existing ? existing.text : "")
  const [label, setLabel] = useState(existing && "text" in existing ? original?.label ?? "" : "")
  const [author, setAuthor] = useState(existing && "text" in existing ? original?.author ?? "" : "")
  const [date, setDate] = useState(existing && "text" in existing ? original?.date ?? "" : "")
  const [id, setId] = useState(record?.id ?? "")
  const [revision, setRevision] = useState(record ? String(record.revision) : "")
  const [loaded, setLoaded] = useState(original?.version)
  const [clause, setClause] = useState(record?.clause ?? "")
  const [termKey, setTermKey] = useState(round ? round.number + "/" + round.clauseId : "")
  const [reading, setReading] = useState(false)
  const [loadFailure, setLoadFailure] = useState(false)
  const [issue, setIssue] = useState<FileIssue>()
  const [warnings, setWarnings] = useState<ReturnWarning[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const termIndex = base.terms.findIndex(item => item.number + "/" + item.clauseId === termKey)
  const term = base.terms[termIndex]
  const selected = base.records.find(item => item.id === id)
  const maximum = (selected?.head ?? 0) - Number(id === base.current.id)
  const current = !!loaded && loaded.id === id && loaded.head === selected?.head && loaded.revision === +revision
  const wording = loaded && current ? revisionText(loaded, clause) : ""
  const manual = kind !== "record" && kind !== "round"
  const long = manual ? text.trim().length > remaining : kind === "record" && wording.length > dealTextLimit
  const ready = !long && (manual ? !!label.trim() && !!text.trim() && !issue :
    kind === "round" ? !!term : current && !!wording.trim())

  async function read(file: File) {
    if (reading || busy || (text && !window.confirm(files("replaceText")))) return
    change()
    setReading(true)
    setIssue(undefined)
    try {
      const { readReturnFile } = await import("@/lib/negotiation-file")
      const result = await readReturnFile(file)
      setText(result.text)
      setWarnings(result.warnings)
    } catch (error) {
      const message = error instanceof Error ? error.message : ""
      setIssue(message === "unsupported" || message === "size" || message === "empty" ? message : "invalid")
    } finally {
      setReading(false)
    }
  }

  async function load() {
    setReading(true)
    setLoadFailure(false)
    setClause("")
    try {
      const value = await version(id, +revision).catch(() => null)
      setLoaded(value ?? undefined)
      setLoadFailure(!value || value.head !== selected?.head)
    } finally {
      setReading(false)
    }
  }

  function add() {
    if (!ready) return
    if (kind === "record") {
      if (!loaded || !current) return
      const input: DealInput = { kind, standing, priority, id, head: loaded.head, revision: loaded.revision, clause: clause || null }
      submit({ input, label: loaded.title, wording, author: "", date: loaded.savedAt.slice(0, 10), version: loaded })
    } else if (kind === "round") {
      if (!term) return
      const { number, heading, clause, clauseId, agreed } = term
      const input: DealInput = { kind, standing: "agreed", priority, latest: base.latest, number, clauseId }
      submit({ input, label: t("term", { number, clause, heading }), wording: agreed, author: "", date: "" })
    } else {
      submit({ input: { kind, standing, priority, text: text.trim() }, label: label.trim(), wording: text.trim(), author: author.trim(), date })
    }
  }

  return <fieldset className="deal-sheet deal-stack" disabled={busy || reading} onChange={change}>
    <h2>{original ? t("editSource") : t("newSource")}</h2>
    <label className="deal-field">{t("type")}
      <select data-deal-kind="" value={kind} onChange={event => {
        const value = event.target.value as DealInput["kind"]
        setKind(value)
        setStanding(value === "proposal" ? "proposed" : "unknown")
        setPriority("unknown")
      }}>
        {kinds.map(value => <option key={value} value={value}>{t(`kind.${value}`)}</option>)}
      </select>
    </label>
    {manual && <>
      <label className="deal-field">{t("label")}
        <input data-deal-label="" value={label} placeholder={t("labelHint")} dir="auto" maxLength={200}
          autoComplete="off" required onChange={event => setLabel(event.target.value)} />
      </label>
      <details className="deal-details" data-deal-attribution="" open={!!original?.author || !!original?.date || undefined}>
        <summary>{t("attribution")}</summary>
        <div className="deal-pair">
          <label className="deal-field">{t("author")}
            <input data-deal-author="" value={author} dir="auto" maxLength={200} autoComplete="off"
              onChange={event => setAuthor(event.target.value)} />
          </label>
          <label className="deal-field">{t("date")}
            <input type="date" data-deal-date="" value={date} max="9999-12-31" onChange={event => setDate(event.target.value)} />
          </label>
        </div>
      </details>
      <div className="deal-row deal-import">
        <input ref={fileInput} data-deal-file="" type="file" hidden accept=".txt,.pdf,.docx" aria-label={t("file")}
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ""
            if (file) void read(file)
          }} />
        <Button type="button" variant="outline" onClick={() => fileInput.current?.click()}>
          <FileUp data-icon="inline-start" aria-hidden="true" />{t("file")}
        </Button>
        <p className="deal-caption">{t("fileLimit")}</p>
      </div>
      {issue && <p role="alert" data-deal-file-error={issue}>{files(`fileError.${issue}`)}</p>}
      {warnings.map(key => <p role="status" className="deal-notice" key={key}>{files(`warnings.${key}`)}</p>)}
      <label className="deal-field">{t("text")}
        <textarea data-deal-text="" value={text} rows={5} required dir="auto" placeholder={t("paste")} spellCheck={false}
          aria-invalid={!!long} onChange={event => {
            setText(event.target.value)
            setIssue(undefined)
            if (!event.target.value) setWarnings([])
          }} />
      </label>
      <p className="deal-caption">{t("privateFields")}</p>
    </>}
    {kind === "record" && (base.records.length ? <>
      <label className="deal-field">{t("record")}
        <select data-deal-record="" value={selected?.id ?? ""} onChange={event => {
          const next = base.records.find(item => item.id === event.target.value)
          setId(next?.id ?? "")
          setRevision(next ? String(next.head - Number(next.id === base.current.id)) : "")
          setLoaded(undefined)
          setLoadFailure(false)
          setClause("")
        }}>
          <option value="">{t("pick")}</option>
          {base.records.map(item => <option key={item.id} value={item.id}>{item.title} · {t("version", { number: item.head })}</option>)}
        </select>
      </label>
      {selected && <div className="deal-row deal-end">
        <label className="deal-field deal-grow">{t("revisionRange", { max: maximum })}
          <input data-deal-revision="" type="number" min={1} step={1} max={maximum} value={revision}
            onChange={event => { setRevision(event.target.value); setLoaded(undefined); setLoadFailure(false) }} />
        </label>
        <Button type="button" data-deal-load="" variant="outline" onClick={() => void load()}
          disabled={!/^[1-9]\d{0,9}$/.test(revision) || +revision > maximum}>{t("load")}</Button>
      </div>}
      {(loadFailure || loaded && !current) && <p role="alert">{t("loadError")}</p>}
      {loaded && current && <>
        <label className="deal-field">{t("clause")}
          <select data-deal-clause="" value={clause} onChange={event => setClause(event.target.value)}>
            <option value="">{t("whole")}</option>
            {loaded.clauses.map(item => <option key={item.id} value={item.clause}>{item.clause}. {item.heading}</option>)}
          </select>
        </label>
        <a className="deal-link" target="_blank" rel="noopener noreferrer"
          href={contractLink(href.slice(0, href.lastIndexOf("/") + 1) + id, { revision: +revision })}>
          {t("openRevision")}<ArrowUpRight aria-hidden="true" />
        </a>
        {wording ? <blockquote dir="auto" className="deal-text">{wording}</blockquote> :
          <p role="alert">{t("emptyRevision")}</p>}
      </>}
    </> : <p className="deal-caption">{t("noRecords")}</p>)}
    {kind === "round" && (base.terms.length ? <>
      <label className="deal-field">{t("termLabel")}
        <select data-deal-term="" value={termIndex < 0 ? "" : String(termIndex)} onChange={event => {
          const picked = event.target.value === "" ? undefined : base.terms[+event.target.value]
          setTermKey(picked ? picked.number + "/" + picked.clauseId : "")
        }}>
          <option value="">{t("pick")}</option>
          {base.terms.map(({ number, clause, heading }, i) =>
            <option value={i} key={i}>{t("term", { number, clause, heading })}</option>)}
        </select>
      </label>
      {term && <blockquote dir="auto" className="deal-text">{term.agreed}</blockquote>}
    </> : <p className="deal-caption">{t("noTerms")}</p>)}
    {reading && <p role="status">{files("reading")}</p>}
    {long && <p role="alert">{manual ? t("tooLong", { remaining }) : t("shorter")}</p>}
    <div className="deal-pair">
      <label className="deal-field">{t("standingLabel")}
        <select data-deal-standing="" value={kind === "round" ? "agreed" : standing} disabled={kind === "round"}
          onChange={event => setStanding(event.target.value as DealStanding)}>
          {standings.map(item => <option key={item} value={item}>{t(`standing.${item}`)}</option>)}
        </select>
      </label>
      <label className="deal-field">{t("priorityLabel")}
        <select data-deal-priority="" value={priority} onChange={event => setPriority(event.target.value as DealPriority)}>
          {priorities.map(item => <option key={item} value={item}>{t(`priority.${item}`)}</option>)}
        </select>
      </label>
    </div>
    <div className="deal-row">
      <Button type="button" data-deal-add="" disabled={!ready} onClick={add}>
        {original ? <Save data-icon="inline-start" aria-hidden="true" /> : <Plus data-icon="inline-start" aria-hidden="true" />}
        {t(original ? "save" : "add")}
      </Button>
      {editing && <Button type="button" variant="ghost" data-deal-reset="" onClick={reset}>{t("cancel")}</Button>}
    </div>
  </fieldset>
}
