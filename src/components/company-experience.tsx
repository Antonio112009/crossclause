// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslations } from "next-intl"
import { ArrowUpRight, BookOpenCheck, ChevronRight, LockKeyhole, Plus, X } from "lucide-react"
import { SemanticReview } from "./semantic-review"
import { protectedRole } from "@/lib/scenario-regression"
import { CustomEditor, CustomRuleText, ScenarioGenerator } from "./scenario-generator"
import { criterionKeys } from "@/lib/custom-scenario"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import {
  experienceTopics, recommendedSafeguards, safeguards, suggestExperience,
  type CatalogueSpec, type CompanyExperienceProps, type ExperienceCommand, type ExperienceFinding, type ExperienceResponse,
  type ExperienceRule, type ExperienceSpec, type ExperienceTopic,
} from "@/lib/company-experience"

type Report = Extract<ExperienceResponse, { status: "ready" }>
type Mutation = Exclude<ExperienceCommand, { action: "read" }>
type Save = (command: Mutation) => void
type Page = "results" | "library" | "create" | "generator" | ExperienceRule

function attention(item: ExperienceFinding) {
  return ["missing", "conflict", "failed"].includes(item.status)
}

function RuleText({ rule }: { rule: ExperienceSpec }) {
  const t = useTranslations("companyExperience")
  if (rule.topic === "custom") return <CustomRuleText rule={rule} />
  return <div className="experience-description">
    <h4>{t(`topics.${rule.topic}`)}</h4>
    <p>{t(`events.${rule.topic}`)}</p>
    <ul>{rule.safeguards.map(key => <li key={key}>{t(`signals.${key}`)}</li>)}</ul>
    <small>{t("scope")} · {t(`scopes.${rule.scope}`)}</small>
  </div>
}

function Editor({ rule, owner, organisation, busy, save }: {
  rule?: ExperienceRule & CatalogueSpec; owner: boolean; organisation: string; busy: boolean; save: Save
}) {
  const t = useTranslations("companyExperience")
  const note = useRef<HTMLTextAreaElement>(null)
  const noteId = useId()
  const scopeId = useId()
  const request = useRef<string>(undefined)
  const [spec, setSpec] = useState<CatalogueSpec | null>(rule ?
    { topic: rule.topic, safeguards: rule.safeguards, scope: rule.scope } : null)
  const [unknown, setUnknown] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [approved, setApproved] = useState(false)
  const valid = !!spec?.safeguards.length

  function change(next: CatalogueSpec | null) {
    setSpec(next)
    setConfirm(false)
    setApproved(false)
    setUnknown(false)
  }
  function submit(action: "activate" | "propose") {
    if (!valid || !spec || busy || (action === "activate" && !(owner && confirm && approved))) return
    request.current ??= rule?.id ?? crypto.randomUUID()
    save({ action, id: request.current, version: rule?.version ?? 0, spec })
  }

  return <div className="experience-editor">
    <fieldset className="experience-fields" disabled={busy}>
      {!rule && <div className="experience-note">
        <label htmlFor={noteId}><LockKeyhole className="size-4" aria-hidden="true" />{t("note")}</label>
        <p id={noteId + "-privacy"}>{t("private")}</p>
        <textarea ref={note} id={noteId} aria-describedby={noteId + "-privacy"} placeholder={t("example")} rows={3}
          autoComplete="off" autoCorrect="off" spellCheck={false} onChange={() => change(null)} />
        <Button type="button" variant="outline" onClick={() => {
          const suggestion = suggestExperience(note.current?.value ?? "")
          change(suggestion)
          setUnknown(!suggestion)
        }}>{t("suggest")}</Button>
        {unknown && <p role="status">{t("unknown")}</p>}
      </div>}
      <label>{t("topic")}
        <select value={spec?.topic ?? ""} onChange={event => {
          const topic = event.target.value as ExperienceTopic
          change({ topic, safeguards: recommendedSafeguards[topic], scope: spec?.scope ?? "all" })
        }}>
          <option disabled value="">{t("choose")}</option>
          {experienceTopics.map(topic => <option key={topic} value={topic}>{t(`topics.${topic}`)}</option>)}
        </select>
      </label>
      {spec && <>
        <fieldset className="experience-signals">
          <legend>{t("expected")}</legend>
          {safeguards.map(key => <label key={key} data-safeguard={key}>
            <input type="checkbox" checked={spec.safeguards.includes(key)} onChange={event => {
              const selected = event.target.checked
              change({ ...spec, safeguards: safeguards.filter(item => key === item ? selected : spec.safeguards.includes(item)) })
            }} />
            {t(`signals.${key}`)}
          </label>)}
        </fieldset>
        <label>{t("scope")}
          <select value={spec.scope} onChange={event => change({ ...spec, scope: event.target.value as ExperienceSpec["scope"] })}>
            <option value="all">{t("scopes.all")}</option>
            <option value="relevant">{t("scopes.relevant")}</option>
          </select>
        </label>
        <p>{t(`scopeHint.${spec.scope}`)}</p>
      </>}
    </fieldset>
    <div className="experience-preview">
      <h3>{t("shared")}</h3>
      <p>{t("discard")}</p>
      {spec && valid ? <div data-experience-preview><RuleText rule={spec} /></div>
        : <p role="status">{t(spec ? "needSignal" : "start")}</p>}
      {valid && <p>{t("limits")}</p>}
      {confirm && spec && owner ? <>
        <label className="experience-confirm"><input type="checkbox" aria-label={t("confirmScope")} checked={approved}
          aria-describedby={scopeId} disabled={busy} onChange={event => setApproved(event.target.checked)} />
          <span id={scopeId}>{t(`confirm.${spec.scope}`, { organisation })}</span></label>
        <div className="experience-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={() => change(spec)}>{t("cancel")}</Button>
          <Button type="button" disabled={!approved || busy} onClick={() => submit("activate")}>{t("activateNow")}</Button>
        </div>
      </> : <div className="experience-actions">
        {!rule && <Button type="button" variant={owner ? "outline" : "default"} disabled={!valid || busy}
          onClick={() => submit("propose")}>{t("propose")}</Button>}
        {owner && <Button type="button" disabled={!valid || busy} onClick={() => setConfirm(true)}>{t("activate")}</Button>}
      </div>}
    </div>
  </div>
}

function LibraryEntry({ rule, organisation, owner, busy, edit, save, review }: {
  review: React.ReactNode
  rule: ExperienceRule; organisation: string; owner: boolean; busy: boolean; edit: () => void; save: Save
}) {
  const t = useTranslations("companyExperience")
  const [decision, decide] = useState<"pause" | "withdraw">()
  const { state, id, version } = rule
  return <article data-experience-rule={id} data-topic={rule.topic} data-state={state} data-version={version}>
    <header><strong>{t(`states.${state}`)}</strong><small>{t("version", { version })}</small></header>
    <RuleText rule={rule} />
    {review}
    {owner && state !== "withdrawn" && (decision ? <>
      <p>{t(`warning.${decision}`, { organisation })}</p>
      <div className="experience-actions">
        <Button type="button" disabled={busy} variant="outline" onClick={() => decide(undefined)}>{t("cancel")}</Button>
        <Button type="button" disabled={busy} variant={decision === "withdraw" ? "destructive" : "default"}
          onClick={() => save({ action: decision, id, version })}>{t(`action.${decision}`)}</Button>
      </div>
    </> : <div className="experience-actions">
      <Button type="button" disabled={busy} variant="outline" onClick={edit}>{t(`edit.${state}`)}</Button>
      {state === "active" && <Button type="button" disabled={busy} variant="ghost" onClick={() => decide("pause")}>{t("pause")}</Button>}
      <Button type="button" disabled={busy} variant="ghost" onClick={() => decide("withdraw")}>{t("withdraw")}</Button>
    </div>)}
  </article>
}

function Results({ report, href, revision, busy, read, renderReview }: {
  renderReview: (rule: ExperienceRule) => React.ReactNode
  report: Report; href: string; revision: number; busy: boolean; read: (revision: number) => void
}) {
  const t = useTranslations("companyExperience")
  const [input, setInput] = useState<string>()
  const selected = Number(input ?? report.revision)
  const valid = Number.isInteger(selected) && selected > 0 && selected <= revision
  return <>
    <div className="experience-actions">
      <label>{t("history")}
        <input type="number" min={1} max={revision} required value={input ?? report.revision} disabled={busy}
          onChange={event => setInput(event.target.value)} aria-invalid={!valid} />
      </label>
      <Button type="button" variant="outline" disabled={!valid || busy} onClick={() => read(selected)}>{t("show")}</Button>
      {revision !== report.revision && <Button type="button" variant="ghost" disabled={busy}
        onClick={() => { setInput(undefined); read(revision) }}>{t("latest", { revision })}</Button>}
    </div>
    <section data-experience-results="" data-revision={report.revision}>
      <h3>{t("revision", { revision: report.revision })}</h3>
      <p>{t(report.findings.length ? "limits" : "empty")}</p>
      {report.findings.map(({ status, rule, revision, clauses, missing }) =>
        <article key={rule.id} data-experience-result={rule.id} data-topic={rule.topic}
          data-version={rule.version} data-status={status} data-revision={revision}>
          <header><strong>{t(`statuses.${status}`)}</strong><small>{t("version", { version: rule.version })}</small></header>
          <RuleText rule={rule} />
          {!!missing.length && <div className="experience-missing">
            <strong>{t("missing")}</strong>
            {missing.map(key => <p key={key} data-missing={key}>{rule.topic === "custom"
              ? rule.custom.criteria[criterionKeys.findIndex(id => id === key)]?.question : t(`questions.${key}`)}</p>)}
          </div>}
          {status === "conflict" && <p>{t("conflictHint")}</p>}
          {clauses.map(({ id, label }) => <a key={id} href={contractLink(href, { revision, clause: id })}
            target="_blank" rel="noopener noreferrer" aria-label={t("open", { label, revision })}>
            <bdi>{t("clause", { label })}</bdi> <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>)}
          {renderReview(rule)}
        </article>)}
    </section>
  </>
}

export function CompanyExperience(props: CompanyExperienceProps) {
  return <ExperiencePanel key={props.href} {...props} />
}

function ExperiencePanel({ semantic, briefRole, href, revision, draft, generate, models, unsaved, organisationName, manage, onNotice, initial, visible }: CompanyExperienceProps) {
  const t = useTranslations("companyExperience")
  // A tablet can hide the inspector mid-edit. Keep the form in the themed workspace.
  const [host, setHost] = useState<Element | null>(null)
  const [page, show] = useState<Page>()
  const [latest, setLatest] = useState<Report | undefined>(initial)
  const [prior, setPrior] = useState<Report>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Exclude<ExperienceResponse["status"], "ready">>()
  const [success, setSuccess] = useState<Mutation["action"]>()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const sequence = useRef(0)
  const changing = useRef(false)
  const open = !!page
  const current = latest?.revision === revision ? latest : undefined
  // Keep the last labelled result mounted through a head refresh. An accepted
  // batch may advance the live editor before its recheck arrives.
  const report = prior ?? (semantic && open ? latest : current)
  const warnings = current?.findings.filter(attention).length ?? 0
  const notice = warnings && !error ? t("notice", { count: warnings, revision }) : undefined

  useEffect(() => {
    onNotice?.(notice ? { label: notice, count: warnings } : undefined)
    return () => onNotice?.(undefined)
  }, [notice, warnings, onNotice])

  function switchPage(next?: Page) {
    setSuccess(undefined)
    setPrior(undefined)
    show(next)
  }

  async function request(command: ExperienceCommand) {
    if (changing.current) return
    changing.current = command.action !== "read"
    const ticket = ++sequence.current
    setBusy(true)
    setError(undefined)
    setSuccess(undefined)
    let response: ExperienceResponse
    try { response = await manage(command) }
    catch { response = { status: "unavailable" } }
    if (ticket !== sequence.current) return
    changing.current = false
    setBusy(false)
    if (response.status !== "ready") {
      setError(response.status)
      if (response.status === "denied") {
        setLatest(undefined)
        setPrior(undefined)
        show(active => active && "results")
      }
      return
    }
    if (command.action === "read" && command.revision !== revision) {
      setPrior(response)
      setLatest(last => last && { ...last, owner: response.owner, rules: response.rules })
    } else {
      setPrior(undefined)
      setLatest(response)
    }
    if (command.action !== "read") {
      setSuccess(command.action)
      show(active => active && "library")
    }
  }

  // A mutation can return a newer head than the one displayed in this editor.
  // Keep the live rules, but only show outcomes for the revision we asked for.
  const needed = !current && (open || visible || !!latest?.findings.length || !!latest?.rules.some(rule => rule.state === "active"))
  const refresh = useEffectEvent(() => void request({ action: "read", revision }))
  useEffect(() => {
    if (!needed || busy || error) return
    const timer = window.setTimeout(refresh, 250)
    return () => window.clearTimeout(timer)
  }, [revision, needed, busy, error])

  useLayoutEffect(() => {
    if (!open) return
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [open])

  const proposals = latest?.owner ? latest.rules.filter(rule => rule.state === "proposed").length : 0
  const limit = (latest?.rules.filter(rule => rule.state !== "withdrawn").length ?? 0) >= 32
  const blocked = busy || Boolean(error)
  const aiAvailable = generate && models?.experienceGenerator
  function renderReview({ id, version }: ExperienceRule) {
    if (!semantic || error || (page === "results" && prior && prior.revision !== revision) ||
        !latest?.rules.some(rule => rule.id === id && rule.version === version && rule.state === "active")) return null
    return <SemanticReview access={semantic} href={href} role={protectedRole(briefRole)}
      revision={revision} unsaved={unsaved} target={{ kind: "company", id, version }} />
  }
  const customEditor = { revision, unsaved, organisationName, draft, owner: !!latest?.owner, busy: blocked || !current, save: request }
  return <>
    <div className="scenario-launch experience-launch">
      <Button type="button" variant="outline" data-check-tool="experience" aria-label={t("title")} aria-haspopup="dialog" onClick={event => {
        setHost(event.currentTarget.closest(".workspace") ?? document.body)
        switchPage("results")
        void request({ action: "read", revision })
      }}>
        <BookOpenCheck data-icon="inline-start" aria-hidden="true" /><span>{t("title")}</span>
        {warnings > 0 && <span className="inspector-tab-count">{warnings}</span>}
        <ChevronRight data-icon="inline-end" aria-hidden="true" />
      </Button>
      {unsaved && <p>{t("unsaved")}</p>}
      <p>{error ? t(`error.${error}`) : current?.findings.length ? t("revision", { revision }) : t("intro")}</p>
      {proposals > 0 && <p>{t("awaiting", { count: proposals })}</p>}
      {current?.findings.map(({ rule, status }) =>
        <div key={rule.id} data-experience-summary={rule.id} data-status={status} data-revision={revision}>
          <strong>{rule.topic === "custom" ? rule.custom.title : t(`topics.${rule.topic}`)}</strong> · {t(`statuses.${status}`)}
        </div>)}
    </div>
    {open && host && createPortal(<dialog ref={dialog} className="experience-dialog" aria-labelledby={title}
      onCancel={event => { event.preventDefault(); switchPage() }} onKeyDown={event => event.stopPropagation()}>
      <header>
        <BookOpenCheck aria-hidden="true" />
        <div><h2 id={title}>{t("title")}</h2><p><bdi>{organisationName}</bdi> · {t(page === "generator" ? "generator.cost" : semantic ? "optionalAi" : "cost")}</p></div>
        <Button type="button" size="icon" variant="ghost" aria-label={t("close")} onClick={() => switchPage()}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <nav aria-label={t("title")}>
        <Button type="button" variant="ghost" aria-pressed={page === "results"} onClick={() => switchPage("results")}>{t("results")}</Button>
        <Button type="button" variant="ghost" aria-pressed={page === "library" || typeof page === "object"}
          onClick={() => switchPage("library")}>{t("library")}
          {proposals > 0 && <span className="inspector-tab-count" title={t("awaiting", { count: proposals })}>{proposals}</span>}
        </Button>
        {aiAvailable && <Button type="button" variant="ghost" aria-pressed={page === "generator"}
          disabled={!current || limit || blocked || unsaved} onClick={() => switchPage("generator")}>{t("generator.start")}</Button>}
        <Button type="button" variant="outline" aria-pressed={page === "create"} disabled={!current || limit || blocked}
          onClick={() => switchPage("create")}><Plus data-icon="inline-start" aria-hidden="true" />{t("create")}</Button>
      </nav>
      <div className="experience-body" key={typeof page === "object" ? page.id : page}>
        {error && <div role="alert">{t(`error.${error}`)}
          <Button type="button" variant="outline" onClick={() => {
            switchPage("library")
            void request({ action: "read", revision })
          }}>{t("refresh")}</Button>
        </div>}
        {busy && <p role="status">{t("loading")}</p>}
        {success && <p role="status">{t(`success.${success}`)}</p>}
        {unsaved && <p>{t("unsaved")}</p>}
        {limit && <p>{t("limit")}</p>}
        {page === "results" && report && <Results renderReview={renderReview} report={report} href={href} revision={revision} busy={busy}
          read={revision => void request({ action: "read", revision })} />}
        {page === "library" && latest && <>
          <h3>{t("library")}</h3>
          <p>{t("policy", { organisation: organisationName })}</p>
          {!latest.rules.length && <p>{t("noRules")}</p>}
          {latest.rules.map(rule => <LibraryEntry review={renderReview(rule)} key={rule.id + rule.version} rule={rule} owner={latest.owner}
            organisation={organisationName} busy={blocked} edit={() => switchPage(rule)} save={request} />)}
        </>}
        {latest && page === "generator" && generate && models?.experienceGenerator &&
          <ScenarioGenerator {...customEditor} generate={generate} models={models} />}
        {latest && (page === "create" || (typeof page === "object" && latest.owner)) &&
          (typeof page === "object" && page.topic === "custom"
            ? <CustomEditor {...customEditor} scenario={page.custom} rule={page} />
            : <Editor owner={latest.owner} rule={typeof page === "object" ? page : undefined}
                organisation={organisationName} busy={blocked || !current} save={request} />)}
      </div>
    </dialog>, host)}
  </>
}
