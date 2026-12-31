// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from "react"
import { ArrowRight, ArrowUpRight, ChevronDown, FilePenLine, GitFork, RefreshCw } from "lucide-react"
import { useTranslations } from "next-intl"
import { inspectProposal } from "@/app/workspace/proposal-impact"
import { SemanticImpact } from "@/components/semantic-impact"
import { Button } from "@/components/ui/button"
import type { ClauseId } from "@/lib/contract"
import { contextualEdits, proposalKey, proposalRoutes, type ProposalImpactResult, type ProposalLocation,
  type ProposalPath, type ProposalRoot } from "@/lib/proposal-impact"

type Scope = { organisationId: string; actorId: string; agreement?: Omit<ProposalRoot, "clause"> }
type Edit = { clause: ClauseId; original: string; replacement: string; expectedEffect?: string; location?: ProposalRoot }
type Located = Edit & { location: ProposalRoot }
const Context = createContext<Scope | undefined>(undefined)

export function ProposalScope({ value, children }: { value?: Scope; children: ReactNode }) {
  return <Context value={value}>{children}</Context>
}

function LocationLink({ row, showContract = true }: { row: ProposalLocation; showContract?: boolean }) {
  return <a href={row.href} target="_blank" rel="noopener noreferrer" className="pi-link">
    {showContract && <bdi>{row.contract} · r{row.revision} · </bdi>}
    <bdi>§ {row.number} {row.title}</bdi> <ArrowUpRight size={13} aria-hidden="true" />
  </a>
}

function CheckRow({ row, path, locations }: {
  row: ProposalLocation; path: ProposalPath[]; locations: ProposalLocation[]
}) {
  const t = useTranslations("proposalImpact")
  const kind = useTranslations("clauseLink.relationships")
  const target = locations[path.at(-1)!.to]
  const [expanded, expand] = useState(false)
  const types = [...new Set(path.flatMap(edge => edge.types))]
  return <div className="pi-row" data-pi-check="">
    <LocationLink row={row} />
    <div className="pi-meta">{path.length === 1 && path[0].semantic
      ? kind("semantic") : t(path.length === 1 ? "direct" : "indirect")} · <bdi>{target.contract} § {target.number}</bdi></div>
    {path.some(edge => edge.semantic?.changed) && <p className="pi-warning">{t("semanticChanged")}</p>}
    <details onToggle={event => expand(event.currentTarget.open)}>
      <summary><ChevronDown size={14} aria-hidden="true" />{t("trace")}</summary>
      <blockquote dir="auto">{row.text}</blockquote>
      <ol className="pi-chain">
        {expanded && path.map(edge => <li key={edge.from}>
          <ArrowRight size={14} aria-hidden="true" />
          <span>{[...edge.types.map(type => kind(type)), ...edge.semantic ? [kind("semantic")] : []].join(" · ")}
            <br /><LocationLink row={locations[edge.to]} /></span>
        </li>)}
      </ol>
      {types.map(type => <p key={type} className="pi-advice">{t("action." + type)}</p>)}
      {path.some(edge => edge.semantic) && <p className="pi-advice">{t("checkMeaning")}</p>}
    </details>
  </div>
}

function Wording({ row, swaps }: { row: ProposalLocation; swaps: Located[] }) {
  const t = useTranslations("proposalImpact")
  const context = contextualEdits(row.text, swaps)
  return <div className="pi-change">
    {context ? <p dir="auto">{context.parts.map((part, i) => <Fragment key={i}>
      {part.before}<del>{part.original}</del>{" "}<ins>{part.replacement}</ins>
    </Fragment>)}{context.tail}</p> : swaps.map((edit, i) =>
      <p key={i} dir="auto"><del>{edit.original}</del>{" "}<ins>{edit.replacement}</ins></p>)}
    {(context ? context.parts.map(part => swaps[part.index]) : swaps).map((edit, i) => edit.expectedEffect && <div key={i}>
      <strong>{t("effect")}{swaps.length > 1 && " " + (i + 1)}</strong> <bdi>{edit.expectedEffect}</bdi>
    </div>)}
  </div>
}

function ImpactList({ edits, result }: { edits: Located[]; result: Extract<ProposalImpactResult, { status: "ready" }> }) {
  const t = useTranslations("proposalImpact")
  const kind = useTranslations("clauseLink.relationships")
  const routes = proposalRoutes(edits.map(e => e.location), result)
  if (!routes) return <p role="status">{t("stale")}</p>
  const { changed, checks, within } = routes
  const groups = Map.groupBy(changed, row => row.projectId + "/" + row.contractId)
  const byLocation = Map.groupBy(edits, edit => proposalKey(edit.location))
  function checkList(start: number, end?: number) {
    return checks.slice(start, end).map(({ row, path }) =>
      <CheckRow key={row.href} row={row} path={path} locations={result.locations} />)
  }
  return <>
    <div className="pi-section">
      <div className="pi-heading"><FilePenLine size={16} aria-hidden="true" />
        <strong>{t("changes")}</strong>
      </div>
      {[...groups].map(([key, rows]) => <div className="pi-row" key={key}>
        <strong><bdi>{rows[0].contract}</bdi> · r{rows[0].revision}</strong>
        {rows.map(row => {
          const swaps = byLocation.get(proposalKey(row))!
          return <div key={row.href} data-pi-changed="">
            <LocationLink row={row} showContract={false} />
            <details>
              <summary><ChevronDown size={14} aria-hidden="true" />{t("compare", { count: swaps.length })}</summary>
              <Wording row={row} swaps={swaps} />
            </details>
          </div>
        })}
      </div>)}
      {within.length > 0 && <details className="pi-row">
        <summary><ChevronDown size={14} aria-hidden="true" />{t("together", { count: within.length })}</summary>
        {within.map(edge => <p className="pi-advice" key={edge.from + "/" + edge.to}>
          <LocationLink row={result.locations[edge.from]} /> → {[...edge.types.map(type => kind(type)),
            ...edge.semantic ? [kind("semantic")] : []].join(" · ")} → <LocationLink row={result.locations[edge.to]} />
          {edge.semantic?.changed && <strong className="pi-warning"> {t("semanticChanged")}</strong>}
        </p>)}
      </details>}
    </div>
    <div className="pi-section">
      <div className="pi-heading"><GitFork size={16} aria-hidden="true" />
        <strong>{t("checks")}{!!checks.length && " · " + checks.length}</strong>
      </div>
      {result.limited && <p role="status" className="pi-warning">{t("limited")}</p>}
      {checks.length ? <>
        <p className="pi-meta">{t("unchanged")}</p>
        {checkList(0, 3)}
        {checks.length > 3 && <details className="pi-row">
          <summary><ChevronDown size={14} aria-hidden="true" />{t("more", { count: checks.length - 3 })}</summary>
          {checkList(3)}
        </details>}
      </> : !result.limited && <p className="pi-meta">{t("none")}</p>}
    </div>
  </>
}

// The automatic reference scan needs only saved addresses. The separate,
// opt-in semantic review prices the substitutions without their rationales.
function Preview({ edits, organisationId, actorId }: Scope & { edits: Located[] }) {
  const t = useTranslations("proposalImpact")
  const roots = [...new Map(edits.map(({ location }) => [proposalKey(location), location])).values()]
  const query = JSON.stringify(roots)
  const [state, set] = useState<ProposalImpactResult>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let sequence = 0
    async function load() {
      const current = ++sequence
      set(undefined)
      if (document.hidden) return
      const reply = await inspectProposal(organisationId, actorId, JSON.parse(query))
        .catch(() => ({ status: "unavailable" as const }))
      if (sequence === current) set(reply)
    }
    // Returning to a tab can deliver both visibility and focus events.
    let timer: number | undefined
    const refresh = () => {
      ++sequence
      set(undefined)
      window.clearTimeout(timer)
      if (!document.hidden) timer = window.setTimeout(load, 50)
    }
    refresh()
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    return () => {
      ++sequence
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
    }
  }, [organisationId, actorId, query, attempt])
  const agreements = new Set(roots.map(row => row.projectId + "/" + row.contractId)).size
  return <section className="pi-preview" aria-label={t("title")} data-proposal-impact={state?.status ?? "loading"}>
    <header>
      <div><strong>{t("title")}</strong>
        <p>{t("count", { edits: edits.length, clauses: roots.length, documents: agreements })}</p>
      </div>
      <Button variant="ghost" type="button" size="icon" aria-label={t("refresh")} title={t("refresh")}
        disabled={!state} onClick={() => retry(n => n + 1)}><RefreshCw aria-hidden="true" /></Button>
    </header>
    {state?.status === "ready" ? <ImpactList edits={edits} result={state} /> :
      <p role="status" className="pi-section">{t(!state ? "loading" : state.status === "stale" ? "stale" : "unavailable")}</p>}
    {state?.status !== "stale" && state?.status !== "invalid" && <div hidden={state?.status !== "ready"}>
      <SemanticImpact organisationId={organisationId} actorId={actorId} edits={edits} recorded={state?.status === "ready" ? state : undefined}
        onConfirmed={() => { set(undefined); retry(n => n + 1) }} />
    </div>}
  </section>
}

export function ProposalImpact({ edits, revision }: { edits: readonly Edit[]; revision?: number }) {
  const scope = useContext(Context)
  if (!scope || !edits.length) return null
  const located: Located[] = []
  for (const edit of edits) {
    const address = edit.location ?? scope.agreement
    if (!address) return null
    const { projectId, contractId } = address
    located.push({ ...edit, location: { projectId, contractId, clause: edit.clause, revision: revision ?? address.revision } })
  }
  return <Preview key={JSON.stringify([scope.actorId, scope.organisationId,
    located.map(e => [proposalKey(e.location), e.original, e.replacement])])}
    {...scope} edits={located} />
}
