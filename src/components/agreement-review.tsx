// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { Check, MessagesSquare, RotateCcw, TextSearch, X } from "lucide-react"
import { EditComparison } from "@/components/agent-edit-cards"
import { AttackSummary, DisputeExchange } from "@/components/contract-attack"
import { ProposalImpact } from "@/components/proposal-impact"
import { Button } from "@/components/ui/button"
import { proposalExplanationLimit } from "@/lib/clause-proposals"
import { independentReviewFindings, type ContractReview, type ReviewDecision, type ReviewDecisionResult, type ReviewFinding } from "@/lib/contract-review"
import type { AttackSetup } from "@/lib/contract-attack"
import type { ChatPassage } from "@/lib/document-conversation"
import type { SimulationSeed } from "@/components/dispute-simulation"

type Decision = ReviewDecision["status"]
type Outcome = ReviewDecisionResult["status"]
type Controls = {
  revision: number
  canDecide: boolean
  busy: boolean
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
  simulate?: (seed: SimulationSeed) => void
  followUp?: (finding: ReviewFinding) => ReactNode
  decide: (finding: string, status: Decision, reason?: string) => Promise<Outcome>
}

export function recordReviewDecision(review: ContractReview, finding: string, status: Decision,
  result: Extract<ReviewDecisionResult, { status: "saved" }>): ContractReview {
  return {
    ...review, findings: review.findings.map(item => item.id !== finding ? item : {
      ...item, edits: item.edits.map(edit => ({
        ...edit, status, proposalNumber: result.numbers[edit.id], appliedRevision: result.revision ?? undefined,
      })),
    }),
  }
}

export function AgreementReview({ review, checked, summary, reuse, ...controls }: Controls & {
  review: ContractReview
  checked: number
  summary: string
  reuse?: (attack: AttackSetup) => void
}) {
  const t = useTranslations("agreementReview")
  const challenge = useTranslations("contractAttack")
  const [party, setParty] = useState("")
  const parties = [...new Set(review.findings.map(finding => finding.party))]
  const accepted = review.findings.filter(finding => finding.edits[0]?.status === "accepted")
  // Only independent acceptances from this review may bridge a revision gap. The server rechecks the ledger.
  const revisions = new Set(accepted.map(finding => finding.edits[0].appliedRevision))
  const changed = revisions.size !== controls.revision - checked ||
    [...revisions].some(revision => !revision || revision <= checked || revision > controls.revision)
  const attack = review.attack
  return <div data-agreement-review data-attack-profile={attack?.profile} className="grid w-full min-w-0 grid-cols-1 gap-2">
    <h3 className="font-semibold">{t("checked", { revision: checked, count: review.clauseCount })}</h3>
    {attack && <div className="grid min-w-0 gap-1 rounded-lg bg-muted p-2">
      <AttackSummary attack={attack} focusLabel={attack.focusLabel} />
      <p className="document-chat-speaker">{challenge("limitations")}</p>
      {reuse && <Button type="button" size="sm" variant="outline" disabled={controls.busy || !controls.canDecide}
        onClick={() => reuse(attack)}>
        <RotateCcw data-icon="inline-start" aria-hidden="true" />{challenge("reuse")}
      </Button>}
    </div>}
    <p className="whitespace-pre-wrap" dir="auto">{summary}</p>
    {!review.findings.length && <p>{attack ? challenge("none") : t("none")}</p>}
    {!attack && <p className="document-chat-speaker">{t("limitations")}</p>}
    {parties.length > 1 && <label className="grid min-w-0 gap-1">
      {t("affected")}
      <select value={party} disabled={controls.busy} onChange={event => setParty(event.target.value)}>
        <option value="">{t("all")}</option>
        {parties.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>}
    {review.findings.filter(finding => !party || party === finding.party).map(finding =>
      <Finding key={finding.id} finding={finding} attack={attack} {...controls}
        stale={changed || accepted.some(other => !independentReviewFindings(finding, other))} />)}
  </div>
}

function Finding({ finding, stale, browse, attack, ...controls }: Controls & { finding: ReviewFinding; stale: boolean; attack?: AttackSetup }) {
  const t = useTranslations("agreementReview")
  const edits = useTranslations("agentEdits")
  const model = useTranslations("modelChat")
  const simulation = useTranslations("simulation")
  const [issue, setIssue] = useState<Exclude<Outcome, "saved">>()
  const first = finding.edits[0]
  const status = first?.status === "pending" && (stale || issue === "stale") ? "stale" : first?.status ?? "question"
  return <section className="review-finding grid min-w-0 grid-cols-1 gap-2 rounded-lg border border-border p-2"
    data-review-finding={finding.id} data-status={status} data-severity={finding.severity} data-kind={finding.kind}>
    <div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs font-semibold text-primary">
        <span>{t(finding.kind)}</span><span className="review-severity">{t(finding.severity)}</span>
      </p>
      <h4 className="mt-1 text-sm font-semibold" dir="auto">{finding.title}</h4>
      <p className="document-chat-speaker">{t("affected")} · <bdi>{finding.party}</bdi></p>
    </div>
    {attack && finding.dispute
      ? <DisputeExchange attack={attack} dispute={finding.dispute} risk={finding.risk} question={finding.question} />
      : <>
        <p className="whitespace-pre-wrap" dir="auto">{finding.risk}</p>
        {finding.question && <p className="rounded-md bg-muted p-2"><strong>{t("clarify")}</strong> <bdi>{finding.question}</bdi></p>}
      </>}
    {finding.evidence.map(item => <div key={item.clause} data-review-evidence={item.clause}>
      <Button type="button" size="sm" variant="ghost" className="h-auto justify-start px-1"
        onClick={event => browse(item, event.currentTarget)}>
        <TextSearch data-icon="inline-start" aria-hidden="true" />
        <span><bdi>{item.label}</bdi> · {t("revision", { revision: item.revision })}</span>
      </Button>
      <blockquote className="whitespace-pre-wrap border-l-2 border-border pl-2" dir="auto">{item.quote}</blockquote>
    </div>)}
    {attack && finding.dispute && controls.simulate && <Button type="button" size="sm" variant="outline"
      aria-haspopup="dialog" disabled={controls.busy} onClick={() => controls.simulate?.({
        claimant: attack.opponent, respondent: attack.protectedParty, issue: finding.dispute!.event,
      })}>
      <MessagesSquare data-icon="inline-start" aria-hidden="true" />{simulation("fromAttack")}
    </Button>}
    {finding.edits.map(edit => <div key={edit.id} data-review-edit={edit.id} className="agent-edit-card grid min-w-0 grid-cols-1">
      <strong><bdi>{edit.label}</bdi></strong>
      <EditComparison edit={edit} />
      {edit.proposalNumber !== undefined && <p className="document-chat-speaker">{edits("proposal", { number: edit.proposalNumber })}</p>}
    </div>)}
    {status !== "stale" && controls.followUp?.(finding)}
    {status === "pending" && (controls.canDecide
      ? <GroupDecision key={controls.revision} {...controls} finding={finding} problem={setIssue} />
      : <p className="document-chat-speaker">{model("saveFirst")}</p>)}
    {status === "stale" ? <p role="alert" className="font-medium">{t("stale")}</p>
      : issue && status === "pending" && <p role="alert">{edits(issue)}</p>}
    {(status === "accepted" || status === "rejected") && <div role="status" className="font-medium text-primary">
      <p>{edits(status)}</p>
      {first.appliedRevision !== undefined && <p>{edits("applied", { revision: first.appliedRevision })}</p>}
    </div>}
  </section>
}

function GroupDecision({ finding, revision, busy, decide, problem }: Pick<Controls, "revision" | "busy" | "decide"> & {
  finding: ReviewFinding
  problem: (issue?: Exclude<Outcome, "saved">) => void
}) {
  const t = useTranslations("agreementReview")
  const challenge = useTranslations("contractAttack")
  const edits = useTranslations("agentEdits")
  const [choice, setChoice] = useState<Decision>()
  const [reason, setReason] = useState("")
  const trigger = useRef<HTMLButtonElement>(null)
  const rejecting = choice === "rejected"
  function cancel() {
    setChoice(undefined)
    setReason("")
    problem()
    requestAnimationFrame(() => trigger.current?.focus())
  }
  async function confirm() {
    if (!choice || busy || (rejecting && !reason.trim())) return
    problem()
    const status = await decide(finding.id, choice, rejecting ? reason.trim() : undefined)
    if (status !== "saved") problem(status)
  }
  return <>
    <div hidden={Boolean(choice)}>
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" className="min-h-8 grow" disabled={busy}
          onClick={event => { trigger.current = event.currentTarget; setChoice("accepted") }}>
          <Check data-icon="inline-start" aria-hidden="true" />{t("accept")}
        </Button>
        <Button type="button" size="sm" variant="outline" className="min-h-8 grow" disabled={busy}
          onClick={event => { trigger.current = event.currentTarget; setChoice("rejected") }}>
          <X data-icon="inline-start" aria-hidden="true" />{t("reject")}
        </Button>
      </div>
    </div>
    {choice && <form onSubmit={event => { event.preventDefault(); void confirm() }}
      onKeyDown={event => {
        if (event.key === "Escape" && !busy && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          cancel()
        }
      }}>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted p-2">
        <legend className="float-left w-full font-semibold">{t(rejecting ? "rejectSet" : "acceptSet", { count: finding.edits.length })}</legend>
        <p><bdi>{finding.title}</bdi> · {edits("revision", { revision })}</p>
        {!rejecting && <ProposalImpact edits={finding.edits} revision={revision} />}
        <p className="text-xs">{t("sharing")}</p>
        {finding.dispute && <p className="text-xs font-semibold">{challenge("sharing")}</p>}
        {rejecting && <label className="grid min-w-0 gap-1">{edits("reason")}
          <textarea required autoFocus rows={3} maxLength={proposalExplanationLimit} value={reason}
            onChange={event => setReason(event.target.value)} />
        </label>}
        <Button type="submit" size="sm" className="min-h-8" disabled={rejecting && !reason.trim()}>
          {edits(rejecting ? "confirmRejection" : "confirmAcceptance")}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="min-h-8" autoFocus={!rejecting} onClick={cancel}>
          {edits("cancel")}
        </Button>
      </fieldset>
    </form>}
  </>
}
