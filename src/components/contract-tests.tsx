// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useLocale, useTranslations } from "next-intl"
import {
  ArrowRight, ArrowUpRight, BookOpen, BookmarkPlus, Check, ChevronRight, CircleAlert, FileDiff, FlaskConical, History, LockKeyhole, Minus, Pencil,
  Plus, RefreshCw, Sparkles, Trash2, TrendingDown, TrendingUp, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { MemoryLink, usePartyMemory } from "./party-memory"
import { ImpactLabel, TestHistory, useTestImpact, type Monitor } from "./contract-test-tracking"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import { targetTitle, type ClauseId } from "@/lib/contract"
import { counterparty, passageChange } from "@/lib/contract-tests"
import type {
  ChainPassage, HistoryCitation, HistoryRun, PartyFact, RunContractTest, SavedTest, TestComparison, TestDefinition, TestOperation, TestResponse,
} from "@/lib/contract-tests"
import type { ConfirmedDraft } from "@/lib/draft-save"
import { depthFor, modelFor, reasoningDepths, type ModelChatOptions, type ReasoningDepth } from "@/lib/model-chat"
import { protectedRole } from "@/lib/scenario-regression"
import "./contract-tests.css"

type Props = Monitor & {
  saved: ConfirmedDraft
  active?: ClauseId
  unsaved: boolean
  manage: RunContractTest
  models?: ModelChatOptions
}
type Comparison = Extract<TestResponse, { comparison: TestComparison }>
type Assessment = Extract<Comparison, { status: "reviewed" }>
type Failure = Exclude<TestResponse, Comparison | { status: "listed" | "saved" | "deleted" | "history" | "impact" | "memory" | "recorded" | "replayed" }>["status"]
type DialogOperation = Extract<TestOperation, { action: "save" | "list" | "delete" | "compare" | "review" | "record" }>

const blankFact = (party: PartyFact["party"]): PartyFact => ({ party, kind: "unknown", text: "", source: "" })
const reference = ({ id, version }: SavedTest) => ({ id, version })

function DefinitionForm({ saved, active, existing, disabled, submit, cancel, dirty, memory }: {
  saved: ConfirmedDraft
  active?: ClauseId
  existing?: TestDefinition
  disabled: boolean
  submit: (definition: TestDefinition) => void
  cancel?: () => void
  dirty: () => void
  memory: ReturnType<typeof usePartyMemory>
}) {
  const t = useTranslations("contractTests")
  const library = useTranslations("scenarioLibrary")
  const { draft, revision } = saved
  const outline = useMemo(() => clauseOutline(draft), [draft])
  const [values, update] = useState<TestDefinition>(() => existing ?? {
    title: "", role: protectedRole(saved.briefRole), expectation: "", facts: [blankFact("company")],
    clause: active && outline.has(active) ? active : draft.order[0], baseline: revision,
  })
  const { facts, baseline, clause } = values
  const [invalid, warn] = useState(false)
  function set(patch: Partial<TestDefinition>) {
    dirty()
    update({ ...values, ...patch })
  }
  function edit(i: number, patch: Partial<PartyFact>) {
    const current = facts[i]
    const detached = { party: current.party, kind: current.kind, text: current.text, source: current.source }
    set({ facts: facts.map((fact, index) => index === i ? { ...detached, ...patch } : fact) })
  }
  const openMemory = (draft?: PartyFact) => memory.open({ facts, draft, use: updated => set({ facts: updated }) })
  const invalidText = (text: string) => invalid && !text.trim()
  return <form className="ct-form" onSubmit={event => {
    event.preventDefault()
    if (!values.title.trim() || !values.expectation.trim() || facts.some(fact => !fact.text.trim())) {
      warn(true)
      return
    }
    submit({ ...values, title: values.title.trim(), expectation: values.expectation.trim(),
      facts: facts.map(fact => ({ ...fact, text: fact.text.trim(), source: fact.source.trim() })) })
  }}>
    <fieldset disabled={disabled}>
      <legend>{t(existing ? "editTitle" : "newTitle")}</legend>
      <div className="ct-fields">
        <label>{t("name")}
          <input data-test-name="" required maxLength={100} value={values.title} placeholder={t("exampleName")}
            aria-invalid={invalidText(values.title)} onChange={e => set({ title: e.target.value })} />
        </label>
        <label>{t("role")}
          <select data-test-role="" value={values.role} onChange={e => set({ role: e.target.value as TestDefinition["role"] })}>
            <option value="supplier">{library("supplier")}</option><option value="client">{library("client")}</option>
          </select>
        </label>
        <label>{t("anchor")}
          <select data-test-clause="" value={clause} onChange={e => set({ clause: e.target.value as ClauseId })}>
            {!outline.has(clause) && <option value={clause} disabled>{t("missingClause")}</option>}
            {[...outline].map(([id, placement]) =>
              <option key={id} value={id}>{placement.number} · {targetTitle(id, draft.clauses)}</option>)}
          </select>
        </label>
        <label>{t("baseline")}
          <input data-test-baseline="" required type="number" min={1} max={revision} value={baseline || ""}
            onChange={e => set({ baseline: Number(e.target.value) })} />
        </label>
      </div>
      <p className="ct-hint">{existing && existing.baseline === baseline && existing.clause === clause
        ? t("keepPin") : t(baseline === revision ? "pinNow" : "pinEarlier", { revision })}</p>
      <label>{t("expectation")}
        <textarea data-test-expectation="" rows={2} required maxLength={600} value={values.expectation}
          placeholder={t("exampleExpectation")} aria-invalid={invalidText(values.expectation)}
          onChange={e => set({ expectation: e.target.value })} />
      </label>
      <div className="ct-row">
        <div className="ct-party-heading"><h4>{t("facts")}</h4><p className="ct-hint">{t("factsHint")}</p></div>
        <Button type="button" data-memory-open="" aria-haspopup="dialog" variant="outline" onClick={() => openMemory()}>
          <BookOpen data-icon="inline-start" aria-hidden="true" />{t("memory.choose")}
        </Button>
      </div>
      {facts.map((fact, i) => <fieldset className="ct-fact" key={i}>
        <legend className="sr-only">{t("fact", { number: i + 1 })}</legend>
        <div className="ct-row">
          <label>{t("party")}
            <select data-test-party="" value={fact.party} onChange={e => edit(i, { party: e.target.value as PartyFact["party"] })}>
              <option value="company">{t("company")}</option><option value="client">{t(counterparty(values.role))}</option>
            </select>
          </label>
          <label>{t("kind")}
            <select data-test-status="" value={fact.kind} onChange={e => edit(i, { kind: e.target.value as PartyFact["kind"] })}>
              {(["confirmed", "unknown", "hypothetical"] as const).map(kind => <option key={kind} value={kind}>{t(kind)}</option>)}
            </select>
          </label>
          {facts.length > 1 && <Button type="button" size="icon" variant="ghost" aria-label={t("remove", { number: i + 1 })}
            onClick={() => set({ facts: facts.filter((_, index) => index !== i) })}><X aria-hidden="true" /></Button>}
        </div>
        <textarea data-test-fact="" aria-label={t("fact", { number: i + 1 })} required rows={2} maxLength={400}
          placeholder={t(fact.party === "company" ? "exampleCompany" : values.role === "client" ? "exampleSupplier" : "exampleClient")}
          aria-invalid={invalidText(fact.text)} value={fact.text} onChange={e => edit(i, { text: e.target.value })} />
        <input data-test-source="" aria-label={t("source", { number: i + 1 })} maxLength={200}
          placeholder={t("sourceHint")} value={fact.source} onChange={e => edit(i, { source: e.target.value })} />
        {fact.memory ? <MemoryLink refData={fact.memory} data={memory.data}
          detach={() => edit(i, {})} apply={next => edit(i, next)} /> :
          !!fact.text.trim() && <Button type="button" data-memory-capture="" aria-haspopup="dialog" size="sm" variant="ghost"
            onClick={() => openMemory(fact)}>
            <BookmarkPlus data-icon="inline-start" aria-hidden="true" />{t("memory.capture")}
          </Button>}
      </fieldset>)}
      <Button type="button" variant="outline" data-test-add="" disabled={facts.length >= 8}
        onClick={() => set({ facts: [...facts, blankFact(facts.some(f => f.party === "company") ? "client" : "company")] })}>
        <Plus data-icon="inline-start" aria-hidden="true" />{t("add")}
      </Button>
      {invalid && <p role="alert">{t("required")}</p>}
    </fieldset>
    <footer className="ct-row">
      <span className="ct-hint">{t("free")}</span>
      {cancel && <Button type="button" variant="ghost" disabled={disabled} onClick={cancel}>{t("cancel")}</Button>}
      <Button type="submit" disabled={disabled} data-test-save=""><FileDiff data-icon="inline-start" aria-hidden="true" />{t("save")}</Button>
    </footer>
  </form>
}

function PassageLink({ passage }: { passage: ChainPassage | HistoryCitation }) {
  const t = useTranslations("contractTests")
  return <a href={passage.href} target="_blank" rel="noopener noreferrer">
    <bdi>{passage.contract}</bdi> · {t("link", { number: passage.number, revision: passage.revision })}
    <ArrowUpRight aria-hidden="true" />
  </a>
}

function pairedPassages({ before, after }: TestComparison) {
  const previous = new Map(before.map(p => [p.key, p]))
  const current = new Map(after.map(p => [p.key, p]))
  const pairs = [...new Set([...current.keys(), ...previous.keys()])].map(key => {
    const a = previous.get(key)
    const b = current.get(key)
    return { key, a, b, change: passageChange(a, b) }
  })
  return { previous, current, pairs }
}

function LocalComparison({ comparison, historical }: { comparison: TestComparison; historical?: boolean }) {
  const t = useTranslations("contractTests")
  const rel = useTranslations("clauseLink.relationships")
  const { previous, current, pairs } = useMemo(() => pairedPassages(comparison), [comparison])
  const count = pairs.filter(pair => pair.change !== "same" && pair.change !== "renumbered").length
  return <section className="ct-comparison" data-test-comparison="">
    <h4>{t("chain")}</h4>
    <p className="ct-hint">{t("changes", { count, total: pairs.length })}</p>
    {pairs.map(({ key, a, b, change }, index) => {
      const diff = a && b && a.text !== b.text ? diffClauseWording(a.text, b.text) : undefined
      return <details key={key} open={(change !== "same" && change !== "renumbered") || (!count && index === 0)}
        data-test-passage="" data-change={change}>
        <summary><span>{t(change)}</span> <bdi>{(b ?? a)!.number} · {(b ?? a)!.title}</bdi></summary>
        <div className="ct-pair">
          {(["before", "after"] as const).map(side => {
            const passage = side === "before" ? a : b
            const chain = side === "before" ? previous : current
            return <div key={side} data-side={side}>
              <h5>{t(historical && side === "after" ? "tracking.atRun" : side)}</h5>
              {passage ? <>
                <PassageLink passage={passage} />
                <p dir="auto">{passage.title}</p>
                <blockquote dir="auto">{!diff ? passage.text : diff.map((part, i) => {
                  if (side === "before" ? part.added : part.removed) return null
                  return part.removed || part.added ? <mark key={i}>{part.value}</mark> : part.value
                })}</blockquote>
                {passage.links.map(({ to, type }, i) => {
                  const target = chain.get(to)
                  return target && <p className="ct-edge" key={i}>
                    <ArrowRight aria-hidden="true" />{rel(type)} · <PassageLink passage={target} />
                  </p>
                })}
              </> : <p className="ct-hint">{t("outsideChain")}</p>}
            </div>
          })}
        </div>
      </details>
    })}
  </section>
}

const icons = { weaker: TrendingDown, stronger: TrendingUp, unchanged: Minus, unclear: CircleAlert }

function Findings({ result, role }: { result: Assessment | NonNullable<HistoryRun["evaluation"]>; role: TestDefinition["role"] }) {
  const t = useTranslations("contractTests")
  const { assessment } = result
  return <section data-test-result="" className="ct-findings" tabIndex={-1}>
    <h4>{t("result")}</h4>
    <p className="ct-hint">{t("usage", { model: result.model, cost: (result.pence / 100).toFixed(2) })}</p>
    {assessment.conditional && <p className="ct-caution">{t("conditional")}</p>}
    <p dir="auto">{assessment.summary}</p>
    {assessment.findings.map((finding, i) => {
      const Icon = icons[finding.change]
      return <article data-test-finding={finding.change} key={i}>
        <h5><Icon aria-hidden="true" />{t(finding.change)}</h5>
        <p dir="auto">{finding.reason}</p>
        <dl>
          <dt>{t("company")}</dt><dd dir="auto">{finding.company}</dd>
          <dt>{t(counterparty(role))}</dt><dd dir="auto">{finding.counterparty}</dd>
        </dl>
        {finding.evidence.map(({ key, side, quote }, number) => {
          const passage = "comparison" in result ? result.comparison[side].find(p => p.key === key)
            : result.citations.find(c => c.key === key && c.side === side)
          return passage && <div key={number} data-side={side}>
            <strong>{t("citations" in result && side === "after" ? "tracking.atRun" : side)}</strong> · <PassageLink passage={passage} />
            <blockquote dir="auto">{quote}</blockquote>
          </div>
        })}
        <p><strong>{t("next")}</strong> <bdi>{finding.next}</bdi></p>
      </article>
    })}
    <p className="ct-hint">{t("limits")}</p>
  </section>
}

function ModelCheck({ models, disabled, report, clear, send }: {
  models?: ModelChatOptions
  disabled: boolean
  report?: Comparison
  clear: () => void
  send: (route: string, depth: ReasoningDepth, approval?: string) => void
}) {
  const t = useTranslations("contractTests")
  const generator = useTranslations("companyExperience.generator")
  const preset = modelFor("review", models?.routes)
  const [route, choose] = useState(preset)
  const [depth, setDepth] = useState<ReasoningDepth>(() => depthFor("review", models?.routes))
  if (!models?.semanticReview || !models.fields.includes("deal")) return <p className="ct-hint">{t("aiOff")}</p>
  const choices = models.models.filter(item => item.id === preset || models.routes?.choices?.includes(item.id))
  const choice = choices.find(item => item.id === route)
  const effective = choice?.reasoning ? depth : "auto"
  return <section className="ct-model">
    <h4><Sparkles aria-hidden="true" />{t("review")}</h4>
    <p className="ct-hint">{t("aiHint")}</p>
    <fieldset className="ct-row" disabled={disabled} onChange={clear}>
      <label>{generator("model")}
        <select data-test-model="" value={route} onChange={e => choose(e.target.value)}>
          {!choice && <option value={route} disabled>{generator("choose")}</option>}
          {choices.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
        </select>
      </label>
      {choice?.reasoning && <label>{generator("depth")}
        <select data-test-depth="" value={depth} onChange={e => setDepth(e.target.value as ReasoningDepth)}>
          {reasoningDepths.map(level => <option key={level} value={level}>{generator("levels." + level)}</option>)}
        </select>
      </label>}
      {report?.status !== "preview" && <Button type="button" data-test-preview="" disabled={!choice || !report}
        onClick={() => send(route, effective)}>{generator("preview")}</Button>}
    </fieldset>
    {report?.status === "preview" && <div data-test-request="" tabIndex={-1}>
      <strong>{report.provider} · {report.model} · {generator("levels." + report.depth)}</strong>
      <p>{report.origin}</p>
      <p>{generator("terms", { bytes: report.bytes, days: report.retentionDays, cost: (report.maxPence / 100).toFixed(2) })}</p>
      <details>
        <summary>{generator("outbound")}</summary>
        <pre tabIndex={0}>{report.instructions}</pre>
        <pre tabIndex={0}>{report.input}</pre>
      </details>
      <p>{t("consent")}</p>
      <div className="ct-row">
        <Button type="button" variant="outline" disabled={disabled} onClick={clear}>{t("cancel")}</Button>
        <Button type="button" data-test-send="" disabled={disabled || !choice}
          onClick={() => send(route, effective, report.approval)}>{t("send")}</Button>
      </div>
    </div>}
  </section>
}

function TestDialog({ saved, active, unsaved, manage, models, close, tracking }: Props & {
  close: () => void; tracking: ReturnType<typeof useTestImpact>
}) {
  const t = useTranslations("contractTests")
  const library = useTranslations("scenarioLibrary")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const generation = useRef(0)
  const dirty = useRef(false)
  const [tests, list] = useState<SavedTest[]>([])
  const [chosen, choose] = useState<SavedTest>()
  const [editing, write] = useState(false)
  const [deleting, confirm] = useState(false)
  const [pending, wait] = useState<DialogOperation["action"] | "sending">()
  const [failure, fail] = useState<Failure>()
  const [result, show] = useState<Comparison>()
  const [history, browse] = useState(false)
  const [recorded, markRecorded] = useState(false)
  const memory = usePartyMemory(manage, chosen, failure, tracking.focus, () => {
    tracking.refresh()
    if (result?.status === "preview" || result?.status === "reviewed") show({ status: "compared", comparison: result.comparison })
  })
  const { revision } = saved
  const busy = !!pending
  const blocked = busy || unsaved
  const impact = tracking.items?.find(item => item.id === chosen?.id && item.version === chosen?.version)
  const replaced = tracking.failed || (!!chosen && !!tracking.items && !impact)
  const invalidMemory = !!impact?.reasons.includes("memory")
  const old = replaced || !!(result && impact && result.comparison.stamp !== impact.stamp)
  const cannotRun = blocked || old || invalidMemory
  const canLeave = () => !dirty.current || window.confirm(t("discard"))

  function select(test?: SavedTest, edit = !test) {
    dirty.current = false
    choose(test)
    browse(false)
    markRecorded(false)
    write(edit)
    confirm(false)
    show(undefined)
    fail(undefined)
    content.current?.scrollTo(0, 0)
  }

  async function request(task: DialogOperation) {
    const token = ++generation.current
    const sending = task.action === "review" && task.approval !== undefined
    wait(sending ? "sending" : task.action)
    fail(undefined)
    if (task.action !== "record") show(undefined)
    try {
      const response = await manage(task)
      if (token !== generation.current) return
      if ("comparison" in response) {
        show(response)
        tracking.refresh()
      } else if (response.status === "recorded") {
        markRecorded(true)
        tracking.refresh()
      } else if (response.status === "saved" || response.status === "listed" || response.status === "deleted") {
        if (response.status !== "listed" || replaced) tracking.refresh(true)
        const remaining = tests.filter(item => item.id !== chosen?.id)
        const next = response.status === "listed" ? response.tests :
          response.status === "saved" ? [response.test, ...remaining] : remaining
        list(next)
        const first = response.status === "listed" && tracking.label
          ? next.find(item => tracking.items?.some(row => row.id === item.id && row.reasons.length)) ?? next[0] : next[0]
        select(first)
        if (first && !unsaved) await request({ action: "compare", test: reference(first), revision })
      } else {
        // Keep the free comparison if spending or retention rules prevent AI review.
        // Never restore an old approval or a model assessment.
        if (task.action === "review" && result && (response.status === "budget" || response.status === "retention")) {
          show({ status: "compared", comparison: result.comparison })
        }
        if (response.status === "denied" || response.status === "withheld") {
          list([])
          select(undefined, false)
        }
        if (response.status !== "history" && response.status !== "replayed" && response.status !== "impact" && response.status !== "memory") {
          fail(response.status)
          tracking.refresh()
        }
      }
    } catch {
      if (token === generation.current) fail(sending ? "uncertain" : "unavailable")
    } finally {
      if (token === generation.current) wait(undefined)
    }
  }

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    void request({ action: "list" })
    return () => {
      generation.current++
      modal.close()
    }
  }, [])

  useLayoutEffect(() => {
    if (failure || pending) {
      content.current?.scrollTo(0, 0)
    } else if (result?.status === "reviewed" || result?.status === "preview") {
      const panel = content.current?.querySelector<HTMLElement>("[data-test-result], [data-test-request]")
      panel?.focus({ preventScroll: true })
      panel?.scrollIntoView({ block: "start" })
    }
  }, [failure, pending, result])

  // Never present an earlier comparison or approval as current after an editor save.
  useLayoutEffect(() => () => {
    generation.current++
    show(undefined)
    wait(undefined)
    fail("stale")
  }, [revision, unsaved])

  const leave = () => { if (canLeave()) close() }
  function open(test?: SavedTest) {
    if (!canLeave()) return
    select(test)
    if (test && !unsaved) void request({ action: "compare", test: reference(test), revision })
  }

  return <dialog ref={dialog} data-test-dialog="" className="contract-tests" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); leave() }} onKeyDown={event => event.stopPropagation()}>
    <header>
      <FlaskConical aria-hidden="true" />
      <div>
        <h2 id={title}>{t("title")}</h2>
        <p className="ct-hint"><LockKeyhole aria-hidden="true" />{t("private", { revision })}</p>
      </div>
      <Button type="button" data-memory-manage="" aria-haspopup="dialog" variant="outline" size="sm"
        disabled={blocked} onClick={() => memory.open({})} aria-label={t("memory.title")}>
        <BookOpen data-icon="inline-start" aria-hidden="true" /><span>{t("memory.title")}</span>
      </Button>
      <Button type="button" size="icon" variant="ghost" data-test-close="" aria-label={t("close")} onClick={leave}>
        <X aria-hidden="true" />
      </Button>
    </header>
    <div className="ct-layout">
      <aside>
        <Button type="button" variant="outline" data-test-new="" disabled={busy || tests.length >= 20 || editing && !chosen}
          onClick={() => open()}><Plus data-icon="inline-start" aria-hidden="true" />{t("new")}</Button>
        {tests.length === 20 && <p className="ct-hint">{t("error.limit")}</p>}
        {tracking.label && <p className="ct-hint" data-impact-count="">{tracking.label}</p>}
        {tracking.failed && <p className="ct-hint">{t("tracking.unavailable")}</p>}
        {tests.length ? <ul aria-label={t("saved")}>{tests.map(test => <li key={test.id}>
          <button type="button" data-test-item="" aria-current={test.id === chosen?.id} disabled={busy} onClick={() => open(test)}>
            <strong dir="auto">{test.definition.title}</strong>
            <span>{t("item", { revision: test.definition.baseline, count: test.definition.facts.length })}</span>
            <ImpactLabel compact impact={tracking.items?.find(entry => entry.id === test.id && entry.version === test.version)} />
          </button>
        </li>)}</ul> : !busy && !failure && <p className="ct-hint">{t("empty")}</p>}
      </aside>
      <div className="ct-content" ref={content}>
        {unsaved && <p className="ct-caution">{library("unsaved")}</p>}
        {pending && <p role="status">{t("pending." + pending)}</p>}
        {failure && <div role="alert" data-test-error={failure}>
          <p>{t("error." + failure)}</p>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => {
            if (canLeave()) void request({ action: "list" })
          }}>{t("reload")}</Button>
        </div>}
        {replaced && chosen && !editing ? <div role="alert">
          <p>{t("error.stale")}</p>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void request({ action: "list" })}>{t("reload")}</Button>
        </div> : editing ? <DefinitionForm saved={saved} active={active} existing={chosen?.definition} memory={memory}
          key={chosen?.id ?? "new"} disabled={blocked} dirty={() => { dirty.current = true; fail(undefined) }}
          submit={definition => void request({ action: "save", revision, definition, ...(chosen && { test: reference(chosen) }) })}
          cancel={tests.length ? () => open(chosen ?? tests[0]) : undefined} /> :
          chosen && <div className="ct-review" key={chosen.id}>
            <div className="ct-row">
              <h3 dir="auto">{chosen.definition.title}</h3>
              <Button type="button" variant="outline" size="sm" data-history-open="" aria-pressed={history} disabled={busy}
                onClick={() => { browse(!history); confirm(false); content.current?.scrollTo(0, 0) }}>
                <History data-icon="inline-start" aria-hidden="true" />{t(history ? "tracking.back" : "tracking.history")}
              </Button>
              {!history && <>
              <Button type="button" data-test-edit="" variant="outline" disabled={blocked} onClick={() => select(chosen, true)}>
                <Pencil data-icon="inline-start" aria-hidden="true" />{t("edit")}
              </Button>
              <Button type="button" data-test-delete="" size="icon" variant="ghost" aria-label={t("delete")} disabled={blocked}
                onClick={() => confirm(true)}><Trash2 aria-hidden="true" /></Button>
              </>}
            </div>
            {history ? <TestHistory key={tracking.focus} manage={manage} test={reference(chosen)}
              cleared={() => { tracking.refresh(); markRecorded(false); show(undefined) }}
              evaluation={run => run.evaluation && <Findings result={run.evaluation} role={run.definition.role} />}
              comparison={snapshot => <LocalComparison comparison={snapshot} historical />} /> : <>
            {deleting && <div className="ct-row ct-caution">
              <p>{t("deleteHint")}</p>
              <Button type="button" variant="outline" disabled={busy} onClick={() => confirm(false)}>{t("cancel")}</Button>
              <Button type="button" data-test-confirm-delete="" disabled={blocked}
                onClick={() => void request({ action: "delete", test: reference(chosen) })}>{t("delete")}</Button>
            </div>}
            <p className="ct-hint">{t("version", {
              version: chosen.version, date: new Date(chosen.updated).toLocaleString(locale),
              role: library(chosen.definition.role), baseline: chosen.definition.baseline,
            })}</p>
            <ImpactLabel impact={impact} />
            <p dir="auto">{chosen.definition.expectation}</p>
            <ul className="ct-facts">{chosen.definition.facts.map((fact, i) => <li key={i}>
              <span>{t(fact.party === "company" ? fact.party : counterparty(chosen.definition.role))} · {t(fact.kind)}</span> <bdi>{fact.text}</bdi>
              {fact.source && <p className="ct-hint">{t("sourceLabel")} · <bdi>{fact.source}</bdi></p>}
              {fact.memory ? <MemoryLink refData={fact.memory} data={memory.data} /> :
                <Button type="button" variant="ghost" size="sm" aria-haspopup="dialog" data-memory-capture="" disabled={blocked}
                  onClick={() => memory.open({ draft: fact })}>
                  <BookmarkPlus data-icon="inline-start" aria-hidden="true" />{t("memory.capture")}
                </Button>}
            </li>)}</ul>
            <div className="ct-row ct-tracking-actions">
              <Button type="button" data-test-compare="" variant="outline" disabled={blocked} onClick={() => open(chosen)}>
                <RefreshCw data-icon="inline-start" aria-hidden="true" />{t("compare")}
              </Button>
              {result?.status === "compared" && <Button type="button" variant="outline" data-history-record=""
                disabled={cannotRun || recorded} onClick={() => void request({ action: "record", revision,
                  stamp: result.comparison.stamp, test: reference(chosen) })}>
                <Check data-icon="inline-start" aria-hidden="true" />{t(recorded ? "tracking.recorded" : "tracking.record")}
              </Button>}
            </div>
            <p className={old ? "ct-caution" : "ct-hint"}>{t(old ? "tracking.stale" : "refresh")}</p>
            {result?.status === "reviewed" && !old && !invalidMemory && <Findings result={result} role={chosen.definition.role} />}
            <ModelCheck models={models} disabled={cannotRun} report={old || invalidMemory ? undefined : result}
              clear={() => { if (result) show({ status: "compared", comparison: result.comparison }) }}
              send={(route, depth, approval) => void request({ action: "review", revision, locale, route, depth,
                test: reference(chosen), ...(approval && { approval }) })} />
            {result && !old && <LocalComparison comparison={result.comparison} />}
            </>}
          </div>}
      </div>
    </div>
    {memory.panel}
  </dialog>
}

export function ContractTests(props: Props) {
  const t = useTranslations("contractTests")
  const [host, setHost] = useState<Element | null>(null)
  const tracking = useTestImpact({ ...props, revision: props.saved.revision, open: !!host })
  const description = useId()
  return <div className="scenario-launch">
    <Button type="button" variant="outline" data-test-open="" data-check-tool="tests" aria-haspopup="dialog" aria-describedby={description}
      onClick={event => setHost(event.currentTarget.closest(".workspace") ?? document.body)}>
      <FlaskConical data-icon="inline-start" aria-hidden="true" /><span>{t("title")}</span>
      <ChevronRight data-icon="inline-end" aria-hidden="true" />
    </Button>
    <p id={description}>{tracking.label ?? t("intro")}</p>
    {host && createPortal(<TestDialog {...props} tracking={tracking} close={() => setHost(null)} />, host)}
  </div>
}
