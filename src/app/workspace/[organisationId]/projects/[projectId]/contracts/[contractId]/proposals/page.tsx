// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import { getFormatter, getTranslations } from "next-intl/server"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { ProposalScope } from "@/components/proposal-impact"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { relatedClauseIds } from "@/lib/clause-impact"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { normaliseRationaleText } from "@/lib/clause-rationale"
import { proposalExplanationLimit, proposalRange } from "@/lib/clause-proposals"
import { isClauseId, readClauseProposalPassage, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { contractLink, contractRevisionNumber, proposalHistoryLink } from "@/lib/contract-links"
import { readClauseProposals } from "@/server/clause-proposals"
import { listContractReferences } from "@/server/contract-references"
import { readContract } from "@/server/contracts"
import { isDraftingQuestionKey, readCurrentDraftingAnswer } from "@/server/drafting-decisions"
import { readOrganisation, validUuid } from "@/server/organisations"
import { saveClauseProposal } from "./actions"
import { ProposalForm, ProposalWording } from "./form"
import { reviewOrConfirmProposals } from "./decisions"
import { ProposalDecisionFields, ProposalDecisionForm } from "./decision-form"
import { saveProposalDisposition } from "./dispositions"
import { ProposalDispositionForm } from "./disposition-form"

export default async function ClauseProposalsPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ clause?: string | string[]; revision?: string | string[]; from?: string | string[];
    to?: string | string[]; before?: string | string[]; proposal?: string | string[]; question?: string | string[]; answer?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { clause, revision, from, to, before, proposal, question, answer } = await searchParams
  const selectedRevision = contractRevisionNumber(revision)
  const cursor = contractRevisionNumber(before)
  const range = proposalRange(from, to)
  const focus = contractRevisionNumber(proposal)
  const source = isDraftingQuestionKey(question) && typeof answer === "string" && validUuid(answer) ? { question, id: answer } : null
  if (![organisationId, projectId, contractId].every(validUuid) || !isClauseId(clause) ||
    (proposal !== undefined && (!focus || cursor || range)) || (revision !== undefined && !selectedRevision) || (before !== undefined && !cursor) ||
    ((from !== undefined || to !== undefined) && (!range || !selectedRevision)) ||
    ((question !== undefined || answer !== undefined) && (!source || !range))) notFound()

  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const context = await Promise.all([readContract(pool, scope), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!context) return <IdentityUnavailable />
  const [head, organisation] = context
  if (!head || !organisation || organisation.role === "reader") notFound()

  const saved = selectedRevision && selectedRevision !== head.revision
    ? await readContract(pool, scope, selectedRevision).catch(() => undefined) : head
  if (saved === undefined) return <IdentityUnavailable />
  if (!saved || !saved.draft.clauses[clause]) notFound()

  if (source && !head.canEdit) notFound()
  const draftAnswer = source ? await readCurrentDraftingAnswer(pool, scope, clause, source).catch(() => undefined) : null
  if (draftAnswer === undefined) return <IdentityUnavailable />
  const answerReason = draftAnswer && normaliseRationaleText(draftAnswer, proposalExplanationLimit)

  const [history, references] = await Promise.all([
    readClauseProposals(pool, scope, { clause, before: cursor ?? undefined, focus: focus ?? undefined }).catch(() => undefined),
    listContractReferences(pool, scope).catch(() => null),
  ])
  if (!history) return <IdentityUnavailable />
  if (focus && !history.entries.length) notFound()
  const passage = range && readClauseProposalPassage(saved.draft, clause, range)
  const [t, rationale, contracts, format] = await Promise.all([getTranslations("clauseProposal"), getTranslations("clauseRationale"),
    getTranslations("contractReferences"), getFormatter()])
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const currentPage = contractLink(href + "/proposals", { clause, revision: selectedRevision ?? undefined })

  function relatedLinks(draft: OrderedDraft, related: ClauseId[], base: number) {
    if (!related.length) return null
    const order = clauseOutline(draft)
    return <details className="snapshot-signing-form">
      <summary>{t("related", { revision: base })}</summary>
      <ul className="discussion-history">
        {related.map(id => <li key={id}><Link href={contractLink(href, { clause: id, revision: base })}>
          {order.get(id)?.number} {targetTitle(id, draft.clauses)}
        </Link></li>)}
      </ul>
    </details>
  }

  const referring = references?.incoming.filter(reference => reference.clause === clause)
  const focusedOpenProposal = focus && head.canEdit ? history.entries.find(entry =>
    entry.number === focus && (entry.status === "proposed" || entry.status === "held")) : undefined

  const canDecide = head.canEdit && history.entries.some(entry => entry.status === "proposed" || entry.status === "held")
  const entries = history.entries.length ? <ol className="clause-note-list">
    {history.entries.map(entry => <li className="clause-note scroll-mt-6 space-y-3" id={"proposal-" + entry.number} key={entry.id}>
      <div className="clause-note-heading"><h3>{t("number", { number: entry.number })}</h3><span>{t(entry.status === "proposed" ? "recorded" : entry.status)}</span></div>
      <ProposalWording passage={entry.passage ?? { before: "", after: "", quote: entry.original }} replacement={entry.replacement} />
      <dl className="space-y-2">
        <div><dt className="font-medium">{t("reason")}</dt><dd className="clause-note-body">{entry.reason}</dd></div>
        <div><dt className="font-medium">{t("expectedEffect")}</dt><dd className="clause-note-body">{entry.expectedEffect}</dd></div>
        {entry.scenario && <div><dt className="font-medium">{t("scenario")}</dt><dd className="clause-note-body">{entry.scenario}</dd></div>}
      </dl>
      {entry.sources.length > 0 ? <ul className="discussion-history" aria-label={t("sources")}>
        {entry.sources.map(({ reference, note }, index) => <li key={index}>
          <strong className="break-all">{reference}</strong>{note && <p className="clause-note-body">{note}</p>}
        </li>)}
      </ul> : <p className="role-label">{rationale("judgement")}</p>}
      {relatedLinks(entry.draft, entry.related, entry.revision)}
      <footer>
        <span>{entry.author} · <time dateTime={entry.recordedAt.toISOString()}>
          {format.dateTime(entry.recordedAt, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
        </time></span>
        <Link href={contractLink(href, { clause, revision: entry.revision })}>{t("basedOn", { revision: entry.revision })}</Link>
      </footer>
      {(entry.status === "withdrawn" || entry.status === "superseded") && <section className="space-y-2">
        {entry.dispositionReason && <p className="clause-note-body">{entry.dispositionReason}</p>}
        {entry.dispositionAt && <p className="discussion-author">{entry.dispositionAuthor} · <time dateTime={entry.dispositionAt.toISOString()}>
          {format.dateTime(entry.dispositionAt, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
        </time></p>}
        {entry.successorNumber && entry.successorRevision && <Link className="stored-project-link"
          href={proposalHistoryLink(href, clause, entry.successorRevision, entry.successorNumber)}>
          {t("supersededBy", { number: entry.successorNumber })}
        </Link>}
      </section>}
      {!focus && canDecide && (entry.status === "proposed" || entry.status === "held") &&
        <Link className="stored-project-link" href={proposalHistoryLink(href, clause, entry.revision, entry.number)}>
          {t("manageProposal", { number: entry.number })}
        </Link>}
      {canDecide && (entry.status === "proposed" || entry.status === "held") &&
        <ProposalDecisionFields id={entry.id} number={entry.number} />}
    </li>)}
  </ol> : <p className="projects-empty">{t("empty")}</p>

  return <RecheckOnRestore><WorkspaceShell organisationId={organisationId} projectId={projectId}>
    <Link href={contractLink(href, { clause: head.draft.clauses[clause] ? clause : undefined })} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{saved.title} · {targetTitle(clause, saved.draft.clauses)}</p></header>
    <div className={passage && head.canEdit ? "grid items-start gap-6 lg:grid-cols-2" : "max-w-3xl"}>
      {source && !draftAnswer && <p role="alert">{t("answerChanged")}</p>}
      {head.canEdit && passage && range && (!source || draftAnswer) && <section className="workspace-projects" aria-labelledby="create-clause-proposal">
        <h2 id="create-clause-proposal">{t("create")}</h2>
        <p>{t("basedOn", { revision: saved.revision })}</p>
        {relatedLinks(saved.draft, relatedClauseIds(saved.draft, clause), saved.revision)}
        {draftAnswer && <>
          <p>{t("answerVisibility")}</p>
          {!answerReason && <>
            <p>{t("summariseAnswer")}</p>
            <p className="clause-note-body">{draftAnswer}</p>
          </>}
        </>}
        <ProposalForm passage={passage} initialReason={answerReason ?? undefined} action={saveClauseProposal.bind(null,
          organisationId, projectId, contractId, clause, saved.revision, range, passage.quote, randomUUID(), source)} />
      </section>}
      <section className="workspace-projects" aria-labelledby="proposal-history">
        <h2 id="proposal-history">{t("history")}</h2>
        {range && !passage && <p role="status">{t("conflict")}</p>}
        {head.canEdit && !range && <p>{t("select")}</p>}
        {!referring ? <p role="status">{t("contractsUnavailable")}</p> : referring.length > 0 && <section aria-labelledby="referring-contracts">
          <h3 className="font-medium" id="referring-contracts">{t("referringContracts")}</h3>
          <ul className="discussion-history">
            {referring.map(reference => <li key={reference.id + reference.source}><Link className="stored-project-link" href={reference.href}>
              {contracts("location", { contract: reference.contract, project: reference.project })} · {reference.number} {reference.title}
            </Link></li>)}
          </ul>
        </section>}
        {canDecide ? <ProposalScope value={{ organisationId, actorId: identity.actor.id, agreement: { projectId, contractId, revision: head.revision } }}>
          <ProposalDecisionForm action={reviewOrConfirmProposals.bind(null,
            organisationId, projectId, contractId, clause, head.revision, randomUUID())}>{entries}</ProposalDecisionForm>
        </ProposalScope> : entries}
        {focusedOpenProposal && <ProposalDispositionForm number={focusedOpenProposal.number}
          action={saveProposalDisposition.bind(null, organisationId, projectId, contractId, clause, {
            id: focusedOpenProposal.id, number: focusedOpenProposal.number, revision: focusedOpenProposal.revision,
          }, randomUUID())} />}
        {(cursor || history.next || focus) && <nav className="revision-navigation" aria-label={t("pages")}>
          {(cursor || focus) && <Link href={currentPage}>{t("newest")}</Link>}
          {history.next && <Link href={currentPage + "&before=" + history.next}>{t("older")}</Link>}
        </nav>}
      </section>
    </div>
  </WorkspaceShell></RecheckOnRestore>
}
