// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useLayoutEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { ArrowUpRight, Check, Sparkles } from "lucide-react"
import { EditComparison } from "@/components/agent-edit-cards"
import { ProposalImpact } from "@/components/proposal-impact"
import { Button } from "@/components/ui/button"
import { proposalExplanationLimit } from "@/lib/clause-proposals"
import { contractLink } from "@/lib/contract-links"
import type { LocalCheck, SemanticDecision, SemanticDecisionResponse, SemanticPreview, SemanticProposal } from "@/lib/semantic-scenario"
import type { ScenarioRole } from "@/lib/scenarios"

export function RequestDetails({ preview }: { preview: SemanticPreview }) {
  const t = useTranslations("semanticReview")
  const generator = useTranslations("companyExperience.generator")
  return <>
    <div>
      <strong>{preview.provider} · {preview.model} · {generator(`levels.${preview.depth}`)}</strong>
      <p>{preview.origin}</p>
      <p>{generator("terms", { bytes: preview.bytes, days: preview.retentionDays, cost: (preview.maxPence / 100).toFixed(2) })}</p>
    </div>
    <details>
      <summary>{t("payload", { count: preview.clauseCount })}</summary>
      <pre tabIndex={0}>{preview.instructions}</pre>
      <pre tabIndex={0}>{preview.input}</pre>
    </details>
  </>
}

export function ChangeSet({ proposal, revision, role, href, submit }: {
  proposal: SemanticProposal
  revision: number
  role: ScenarioRole
  href: string
  submit: (decision: SemanticDecision) => void
}) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const edits = useTranslations("agentEdits")
  const [stage, setStage] = useState<"replay" | "reject">()
  const [reason, setReason] = useState("")
  const trigger = useRef<HTMLButtonElement>(null)
  const replayHeading = useRef<HTMLElement>(null)
  const notice = useId()
  const { replay, ticket } = proposal
  useLayoutEffect(() => {
    if (stage === "replay") replayHeading.current?.focus()
  }, [stage])

  function cancel() {
    setStage(undefined)
    setReason("")
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return <section className="semantic-stack" data-semantic-proposal="">
    <h4>{t("set", { count: proposal.edits.length })}</h4>
    {proposal.edits.map(edit => <div key={edit.id} data-semantic-edit={edit.clause} className="semantic-stack semantic-edit">
      <a href={contractLink(href, { revision, clause: edit.clause })} target="_blank" rel="noopener noreferrer"
        aria-label={library("openClause", { label: edit.label, revision })}>
        <bdi>{edit.label}</bdi> <ArrowUpRight aria-hidden="true" />
      </a>
      <EditComparison edit={edit} />
    </div>)}
    {stage !== "reject" && <ProposalImpact edits={proposal.edits} revision={revision} />}
    <p id={notice} className="semantic-sharing">{t("sharing")}</p>
    <div className="semantic-actions" hidden={!!stage}>
      <Button type="button" data-semantic-accept="" aria-describedby={notice} onClick={() => submit({ ticket, action: "accept" })}>
        <Check data-icon="inline-start" aria-hidden="true" />{t("accept")}
      </Button>
      {replay && <Button type="button" variant="outline" data-semantic-replay="" onClick={event => {
        trigger.current = event.currentTarget
        setStage("replay")
      }}><Sparkles data-icon="inline-start" aria-hidden="true" />{t("recheck")}</Button>}
      <Button type="button" variant="ghost" data-semantic-reject="" onClick={event => {
        trigger.current = event.currentTarget
        setStage("reject")
      }}>{t("reject")}</Button>
    </div>
    {stage && <div className="semantic-request semantic-stack" onKeyDown={event => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }}>
      {stage === "reject" ? <>
        <label>{edits("reason")}
          <textarea required autoFocus rows={3} maxLength={proposalExplanationLimit} value={reason}
            data-semantic-reason="" onChange={event => setReason(event.target.value)} />
        </label>
        <Button type="button" disabled={!reason.trim()} data-semantic-reject-confirm="" aria-describedby={notice}
          onClick={() => submit({ ticket, action: "reject", reason: reason.trim() })}>{edits("confirmRejection")}</Button>
      </> : replay && <div className="semantic-stack" data-semantic-replay-preview="">
        <strong tabIndex={-1} ref={replayHeading}>{t("projected", { revision: revision + 1, role: library(role) })}</strong>
        <p>{t("recheckNotice")}</p>
        <RequestDetails preview={replay} />
        <Button type="button" data-semantic-replay-confirm="" aria-describedby={notice}
          onClick={() => submit({ ticket, action: "accept", replayApproval: replay.approval })}>
          {t("confirmReplay")}
        </Button>
      </div>}
      <Button type="button" variant="ghost" onClick={cancel}>{edits("cancel")}</Button>
    </div>}
  </section>
}

export function DecisionOutcome({ decision, before, company }: {
  decision: SemanticDecisionResponse
  before: number
  company: boolean
}) {
  const t = useTranslations("semanticReview")
  const library = useTranslations("scenarioLibrary")
  const experience = useTranslations("companyExperience")
  const status = (value: LocalCheck) => company || value === "failed"
    ? experience(`statuses.${value}`) : library(`coverage.${value}`)
  if (decision.status !== "saved") return <p role="alert" data-semantic-decision-error={decision.status}>
    {t(`decisionErrors.${decision.status}`)}
  </p>
  const { revision, local, replay } = decision
  if (revision === null) return <p role="status" data-semantic-saved="rejected">{t("rejected")}</p>
  return <div data-semantic-saved="accepted" className="semantic-stack semantic-outcome">
    <strong role="status">{t("accepted", { revision })}</strong>
    {local && <p data-semantic-local="">{t("local", {
      before, after: revision, oldSignal: status(local.before), newSignal: status(local.after),
    })}</p>}
    {!replay && <p>{t("noRecheck")}</p>}
    {replay && replay.status !== "reviewed" && <p role="alert" data-semantic-replay-error={replay.status}>
      {t("unconfirmed")} {replay.status !== "preview" && t(`errors.${replay.status}`)}
    </p>}
  </div>
}
