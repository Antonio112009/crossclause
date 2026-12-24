// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import { getFormatter, getTranslations } from "next-intl/server"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { InspectorPassage } from "@/components/inspector-passage"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { isClauseId, targetTitle } from "@/lib/contract"
import { contractLink, contractRevisionNumber, proposalHistoryLink } from "@/lib/contract-links"
import { readClauseRationale, readRationaleDraftingAnswer } from "@/server/clause-rationale"
import { readContract } from "@/server/contracts"
import { isDraftingQuestionKey } from "@/server/drafting-decisions"
import { readOrganisation, validUuid } from "@/server/organisations"
import { saveRationale } from "./actions"
import { RationaleForm } from "./form"

export default async function ClauseRationalePage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{
    clause?: string | string[]; revision?: string | string[]; before?: string | string[]; entry?: string | string[]
    question?: string | string[]; answer?: string | string[]
  }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { clause, revision, before, entry, question, answer } = await searchParams
  const selectedRevision = contractRevisionNumber(revision)
  const decision = isDraftingQuestionKey(question) && typeof answer === "string" && validUuid(answer) ? { question, id: answer } : null
  if (![organisationId, projectId, contractId].every(validUuid) || !isClauseId(clause) ||
    (revision !== undefined && !selectedRevision) || (before !== undefined && (typeof before !== "string" || !validUuid(before)))) notFound()
  if (entry !== undefined && (typeof entry !== "string" || !validUuid(entry) || !selectedRevision || before ||
    question !== undefined || answer !== undefined)) notFound()
  if ((question !== undefined || answer !== undefined) && (!decision || !selectedRevision || before)) notFound()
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
  if (decision && !head.canEdit) notFound()

  const rationale = await Promise.all([
    readClauseRationale(pool, scope, { clause, revision: saved.revision, before, entryId: entry }),
    decision ? readRationaleDraftingAnswer(pool, scope, clause, saved.revision, decision) : null,
  ]).catch(() => undefined)
  if (!rationale) return <IdentityUnavailable />
  const [detail, draftAnswer] = rationale
  if (!detail || (entry && !detail.entries.length)) notFound()
  if (decision && !draftAnswer) notFound()
  const [t, proposalText, format] = await Promise.all([
    getTranslations("clauseRationale"), getTranslations("clauseProposal"), getFormatter(),
  ])
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const currentPage = contractLink(href + "/rationale", { clause, revision: saved.revision })
  const title = targetTitle(clause, saved.draft.clauses)
  // The first revision holds the starting text, so it has no change to explain.
  const changed = detail.changed && saved.revision > 1
  const write = saveRationale.bind(null, organisationId, projectId, contractId, clause, saved.revision,
    changed ? saved.revision : detail.missing)

  return <RecheckOnRestore><WorkspaceShell organisationId={organisationId} projectId={projectId}>
    <Link href={contractLink(href, { clause, revision: selectedRevision ?? undefined })} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{saved.title} · {title}</p></header>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="workspace-projects" aria-labelledby="rationale-wording">
        <h2 id="rationale-wording">{t("wording", { revision: saved.revision })}</h2>
        <InspectorPassage order={clauseOutline(saved.draft)} body={saved.draft.clauses[clause]} />
        {detail.missing === saved.revision ? <p role="status" className="role-label">{t("missingReason")}</p>
          : detail.missing && <p role="status">{t("missingReasonAt", { revision: detail.missing })}{" "}
            <Link className="stored-project-link" href={contractLink(href, { clause, revision: detail.missing })}>
              {t("openRevision", { revision: detail.missing })}
            </Link>
          </p>}
      </section>
      <section className="workspace-projects" aria-labelledby="rationale-history">
        <h2 id="rationale-history">{t("history")}</h2>
        {entry && <Link href={currentPage} className="stored-project-link">{t("allEntries")}</Link>}
        {draftAnswer ? <section className="snapshot-signing-form" aria-labelledby="rationale-from-answer">
          <h3 id="rationale-from-answer">{t("fromAnswer")}</h3>
          <p>{t("answerVisibility")}</p>
          {draftAnswer.reason === null && <>
            <p>{t("summariseAnswer")}</p>
            <p className="clause-note-body">{draftAnswer.body}</p>
          </>}
          <RationaleForm key={decision?.id} changed={changed} initialReason={draftAnswer.reason ?? ""}
            action={write.bind(null, randomUUID(), null, decision)} />
          <Link className="stored-project-link mt-3" href={currentPage}>{t("cancelAnswer")}</Link>
        </section> : head.canEdit && <details className="snapshot-signing-form">
          <summary>{t("add")}</summary>
          <RationaleForm changed={changed || detail.missing !== null} action={write.bind(null, randomUUID(), null, null)} />
        </details>}
        {detail.entries.length ? <ol className="clause-note-list">
          {detail.entries.map(entry => <li className="clause-note scroll-mt-6" key={entry.id} id={"rationale-" + entry.id}>
            <div className="clause-note-heading">
              <h3>{t(`outcome.${entry.outcome}`)}</h3>
              <span>{entry.replaced ? t("replaced") : entry.sources.length ? t("referenced") : t("judgement")}</span>
            </div>
            <p className="clause-note-body">{entry.reason}</p>
            {entry.sources.length > 0 && <ul className="discussion-history" aria-label={t("sources")}>
              {entry.sources.map(({ reference, note }, index) => <li key={index}>
                <strong className="break-all">{reference}</strong>{note && <p className="clause-note-body">{note}</p>}
              </li>)}
            </ul>}
            <footer>
              <span>{entry.author} · <time dateTime={entry.recordedAt.toISOString()}>
                {format.dateTime(entry.recordedAt, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
              </time></span>
              {entry.origin && <Link href={proposalHistoryLink(href, clause, entry.origin.revision, entry.origin.number)}>
                {proposalText("number", { number: entry.origin.number })}
              </Link>}
              <Link href={contractLink(href, { clause, revision: entry.revision })}>{t("openRevision", { revision: entry.revision })}</Link>
              {entry.decision && <Link prefetch={false} href={href + "/decisions?" + new URLSearchParams({
                question: entry.decision.question, entry: entry.decision.id,
              })}>{t("openAnswer")}</Link>}
            </footer>
            {head.canEdit && !entry.replaced && entry.outcome !== "superseded" && <details className="snapshot-signing-form">
              <summary>{t("manage")}</summary>
              <RationaleForm changed={changed} previous={entry}
                action={saveRationale.bind(null, organisationId, projectId, contractId, clause, entry.revision, null, randomUUID(), entry.id, null)} />
            </details>}
          </li>)}
        </ol> : <p className="projects-empty">{t("empty")}</p>}
        {(before || detail.next) && <nav className="revision-navigation" aria-label={t("pages")}>
          {before && <Link href={currentPage}>{t("newest")}</Link>}
          {detail.next && <Link href={currentPage + "&before=" + detail.next}>{t("older")}</Link>}
        </nav>}
      </section>
    </div>
  </WorkspaceShell></RecheckOnRestore>
}
