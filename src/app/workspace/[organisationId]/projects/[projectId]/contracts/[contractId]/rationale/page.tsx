// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import { getFormatter, getTranslations } from "next-intl/server"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { InspectorPassage } from "@/components/inspector-passage"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { isClauseId, targetTitle } from "@/lib/contract"
import { contractLink, contractRevisionNumber } from "@/lib/contract-links"
import { readClauseRationale } from "@/server/clause-rationale"
import { readContract } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { saveRationale } from "./actions"
import { RationaleForm } from "./form"

export default async function ClauseRationalePage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ clause?: string | string[]; revision?: string | string[]; before?: string | string[]; entry?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { clause, revision, before, entry } = await searchParams
  const selectedRevision = contractRevisionNumber(revision)
  if (![organisationId, projectId, contractId].every(validUuid) || !isClauseId(clause) ||
    (revision !== undefined && !selectedRevision) || (before !== undefined && (typeof before !== "string" || !validUuid(before)))) notFound()
  if (entry !== undefined && (typeof entry !== "string" || !validUuid(entry) || !selectedRevision || before)) notFound()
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

  const detail = await readClauseRationale(pool, scope, { clause, revision: saved.revision, before, entryId: entry }).catch(() => undefined)
  if (!detail) return <IdentityUnavailable />
  if (entry && !detail.entries.length) notFound()
  const [t, format] = await Promise.all([getTranslations("clauseRationale"), getFormatter()])
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const currentPage = contractLink(href + "/rationale", { clause, revision: saved.revision })
  const title = targetTitle(clause, saved.draft.clauses)
  const write = saveRationale.bind(null, organisationId, projectId, contractId, clause, saved.revision)

  return <RecheckOnRestore><IdentityShell wide actions={<SignOutButton />}>
    <Link href={contractLink(href, { clause, revision: selectedRevision ?? undefined })} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{saved.title} · {title}</p></header>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="workspace-projects" aria-labelledby="rationale-wording">
        <h2 id="rationale-wording">{t("wording", { revision: saved.revision })}</h2>
        <InspectorPassage order={clauseOutline(saved.draft)} body={saved.draft.clauses[clause]} />
        {detail.changed && !detail.explained && <p role="status" className="role-label">{t("missingReason")}</p>}
      </section>
      <section className="workspace-projects" aria-labelledby="rationale-history">
        <h2 id="rationale-history">{t("history")}</h2>
        {entry && <Link href={currentPage} className="stored-project-link">{t("allEntries")}</Link>}
        {head.canEdit && !entry && <details className="snapshot-signing-form">
          <summary>{t("add")}</summary>
          <RationaleForm changed={detail.changed} action={write.bind(null, randomUUID(), null)} />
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
              <Link href={contractLink(href, { clause, revision: entry.revision })}>{t("openRevision", { revision: entry.revision })}</Link>
            </footer>
            {head.canEdit && !entry.replaced && entry.outcome !== "superseded" && <details className="snapshot-signing-form">
              <summary>{t("manage")}</summary>
              <RationaleForm changed={detail.changed} previous={entry}
                action={saveRationale.bind(null, organisationId, projectId, contractId, clause, entry.revision, randomUUID(), entry.id)} />
            </details>}
          </li>)}
        </ol> : <p className="projects-empty">{t("empty")}</p>}
        {(before || detail.next) && <nav className="revision-navigation" aria-label={t("pages")}>
          {before && <Link href={currentPage}>{t("newest")}</Link>}
          {detail.next && <Link href={currentPage + "&before=" + detail.next}>{t("older")}</Link>}
        </nav>}
      </section>
    </div>
  </IdentityShell></RecheckOnRestore>
}
