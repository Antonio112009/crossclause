// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowRight, MessagesSquare, Plus, RefreshCw, Square, X } from "lucide-react"
import { simulate } from "@/app/workspace/simulation"
import { Button } from "@/components/ui/button"
import { SimulationSetupForm } from "@/components/simulation-setup"
import { CaseSummary, RequestPreview, Transcript, type SimulationPreview } from "@/components/simulation-record"
import type { ModelChatOptions } from "@/lib/model-chat"
import { simulationStep, type Simulation, type SimulationCommand, type SimulationError, type SimulationSetup } from "@/lib/simulation"

export type SimulationSeed = Pick<SimulationSetup, "claimant" | "respondent" | "issue">
type Action = (cmd: SimulationCommand) => Promise<SimulationPreview | undefined>

export function DisputeSimulation({ options, contractHref, conversation, revision, saved, clause, seed, linkedId, close }: {
  options: ModelChatOptions
  contractHref: string
  conversation: string
  revision: number
  saved: boolean
  clause?: { id: string; label: string }
  seed?: SimulationSeed
  linkedId?: string
  close: () => void
}) {
  const t = useTranslations("simulation")
  const centre = useTranslations("taskCentre")
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<SimulationError>()
  const [runs, setRuns] = useState<Simulation[]>()
  const [chosen, setChosen] = useState<string | undefined>(linkedId)
  const [unavailableLink, setUnavailableLink] = useState(false)
  const [initial, setInitial] = useState<Partial<SimulationSetup> | undefined>(seed)
  const [generation, setGeneration] = useState(0)
  const { organisationId, projectId, contractId } = options
  const current = runs?.find(run => run.id === chosen)

  function select(id?: string, setup?: Partial<SimulationSetup>) {
    setProblem(undefined)
    setInitial(setup)
    setChosen(id)
    setGeneration(n => n + 1)
  }

  const request = useCallback<Action>(async command => {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setProblem(undefined)
    try {
      const result = await simulate({ organisationId, projectId, contractId }, command)
      if (!dialog.current?.open) return
      if (result.status === "listed") {
        // Never fall back to the latest dispute when a private link no longer resolves.
        if (linkedId && !result.simulations.some(item => item.id === linkedId)) {
          setRuns(undefined)
          setUnavailableLink(true)
          return
        }
        setUnavailableLink(false)
        setRuns(result.simulations)
        setChosen(id => result.simulations.some(item => item.id === id) ? id : seed ? undefined : result.simulations[0]?.id)
        setGeneration(n => n + 1)
      } else if (result.status === "saved") {
        const next = result.simulation
        setRuns(previous => previous?.some(item => item.id === next.id)
          ? previous.map(item => item.id === next.id ? next : item)
          : [next, ...previous ?? []])
        setChosen(next.id)
      } else if (result.status === "preview") {
        return result
      } else {
        setProblem(result.status)
        if (result.status === "withheld" || result.status === "denied") {
          setRuns(undefined)
          setInitial(undefined)
          setChosen(linkedId)
          if (linkedId) setUnavailableLink(true)
        }
      }
    } catch {
      setProblem("unavailable")
    } finally {
      locked.current = false
      setBusy(false)
    }
  }, [organisationId, projectId, contractId, seed, linkedId])

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useEffect(() => {
    const frame = requestAnimationFrame(() => void request({ action: "list", conversation }))
    return () => cancelAnimationFrame(frame)
  }, [conversation, request])
  useEffect(() => {
    const view = body.current
    if (!view) return
    const last = view.querySelector("[data-assessment]") ?? [...view.querySelectorAll("[data-round]")].at(-1)
    if (last) last.scrollIntoView({ block: "start" })
    else view.scrollTop = 0
  }, [chosen, current?.version, generation])

  return <dialog className="simulation-dialog" ref={dialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); close() }} onKeyDown={event => event.stopPropagation()}>
    <header>
      <MessagesSquare className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0 grow">
        <h2 id={title}>{t("title")}</h2>
        <p className="simulation-note">{t("private")}</p>
      </div>
      {busy && <span role="status" className="simulation-note">{t("working")}</span>}
      <Button type="button" size="icon" variant="ghost" aria-label={t("close")} title={t("close")} onClick={close}>
        <X aria-hidden="true" />
      </Button>
    </header>
    <div className="simulation-layout">
      <nav data-simulation-history aria-label={t("history")}>
        <div className="flex items-center gap-2">
          <Button className="grow" variant="outline" type="button" disabled={busy || !runs} onClick={() => select()}>
            <Plus data-icon="inline-start" aria-hidden="true" />{t("new")}
          </Button>
          <Button variant="ghost" size="icon" type="button" aria-label={t("refresh")} title={t("refresh")}
            disabled={busy} onClick={() => void request({ conversation, action: "list" })}>
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
        <div className="simulation-history-list">
          {runs?.length === 0 && <p className="simulation-note">{t("empty")}</p>}
          {runs?.map(run => <button key={run.id} type="button" data-case={run.id} aria-current={chosen === run.id || undefined}
            disabled={busy} onClick={() => select(run.id)}>
            <span className="line-clamp-2" dir="auto">{run.setup.issue}</span>
            <span className="simulation-note">{t("pinned", { revision: run.revision })} · {
              run.stopped ? t("stopped") : run.assessment ? t("complete") :
                simulationStep(run).assessment ? t("assessment") : t("round", { round: simulationStep(run).round })}</span>
          </button>)}
        </div>
      </nav>
      <div className="simulation-body" ref={body} tabIndex={0}>
        {unavailableLink ? <p role="status" data-task-unavailable="">{centre("unavailableTurn")}</p>
          : problem && <p role="alert" className="simulation-error">{t(`error.${problem}`)}</p>}
        {runs && (current
          ? <div data-simulation-run={current.id} className="simulation-run">
            <CaseSummary run={current} revision={revision} busy={busy} reuse={() => select(undefined, current.setup)} />
            <Transcript run={current} href={contractHref} />
            <Stage key={generation + ":" + current.id + ":" + current.version}
              run={current} conversation={conversation} request={request} busy={busy} />
          </div>
          : <SimulationSetupForm key={generation} options={options} revision={revision} saved={saved} clause={clause}
            initial={initial} busy={busy} start={setup => void request({ action: "start", id: crypto.randomUUID(), conversation, revision, setup })} />)}
      </div>
    </div>
  </dialog>
}

function Stage({ run, conversation, request, busy }: { run: Simulation; conversation: string; request: Action; busy: boolean }) {
  const t = useTranslations("simulation")
  const format = useFormatter()
  const [text, setText] = useState("")
  const [preview, setPreview] = useState<SimulationPreview>()
  const [stopping, setStopping] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const { assessment, round, missing } = simulationStep(run)
  const { id, version, setup: { human } } = run
  const needsHuman = human && missing.includes(human)
  const retry = run.charges.some(item => item.round === round &&
    (item.role === "arbiter" ? assessment : !assessment && missing.includes(item.role)))
  const ready = !needsHuman || text.trim() !== ""

  useEffect(() => {
    if (preview || stopping) panel.current?.scrollIntoView({ block: "start" })
  }, [preview, stopping])

  async function advance(approval?: string) {
    if (!ready || busy) return
    setPreview(undefined)
    const next = await request({ action: "advance", conversation, id, version,
      ...(needsHuman && { humanText: text.trim() }), ...(approval && { approval }) })
    setPreview(next)
  }

  if (run.assessment) return null
  if (run.stopped) return <p className="simulation-note" role="status">{t("stoppedHelp")}</p>
  if (run.pendingUntil) return <p role="status">{t("running", {
    time: format.dateTime(new Date(run.pendingUntil), { timeZone: "UTC", timeStyle: "medium" }),
  })}</p>
  return <section ref={panel} className="simulation-stage">
    <h4>{assessment ? t("assessment") : t("round", { round })}</h4>
    <p className="simulation-note">{assessment ? t("assessmentHelp") : t("roundHelp")}</p>
    {retry && <p role="status">{t("retry")}</p>}
    {needsHuman && <label>{t("statement")}
      <textarea required rows={4} maxLength={3000} disabled={busy || stopping} placeholder={t("statementHelp")} value={text}
        onChange={event => { setText(event.target.value); setPreview(undefined) }} />
    </label>}
    {stopping ? <>
      <p>{t("stopHelp")}</p>
      <div className="simulation-actions">
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setStopping(false)}>{t("cancel")}</Button>
        <Button type="button" disabled={busy} onClick={() => void request({ conversation, action: "stop", id, version })}>
          {t("confirmStop")}
        </Button>
      </div>
    </> : <>
      {preview && <RequestPreview run={run} preview={preview} />}
      <div className="simulation-actions">
        <Button type="button" variant="ghost" size="sm" disabled={busy}
          onClick={() => { setPreview(undefined); setStopping(true) }}>
          <Square data-icon="inline-start" aria-hidden="true" />{t("stop")}
        </Button>
        {preview
          ? <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setPreview(undefined)}>{t("cancel")}</Button>
            <Button type="button" disabled={busy} onClick={() => void advance(preview.approval)}>
              {t(assessment ? "confirmAssessment" : "confirmRound")}
            </Button>
          </div>
          : <Button type="button" disabled={busy || !ready} onClick={() => void advance()}>
            {t(assessment ? "previewAssessment" : "previewRound")}<ArrowRight data-icon="inline-end" aria-hidden="true" />
          </Button>}
      </div>
    </>}
  </section>
}
