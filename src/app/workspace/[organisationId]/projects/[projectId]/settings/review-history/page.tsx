// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { contractRevisionNumber } from "@/lib/contract-links"
import { validUuid } from "@/server/organisations"
import { listProjectReviewHistory } from "@/server/snapshot-review-requests"

type Props = {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}

export default async function ProjectReviewHistoryPage({ params, searchParams }: Props) {
  const [{ organisationId, projectId }, { before }] = await Promise.all([params, searchParams])
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  let cursor
  if (before !== undefined) {
    if (typeof before !== "string") notFound()
    const [contractId, revisionValue, extra] = before.split("/", 3)
    const revision = contractRevisionNumber(revisionValue)
    if (extra !== undefined || !validUuid(contractId) || revision === null) notFound()
    cursor = { contractId, revision }
  }
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const [history, t, format] = await Promise.all([
    listProjectReviewHistory(identity.runtime.applicationPool, scope, cursor).catch(() => undefined),
    getTranslations("projectReviewHistory"), getFormatter(),
  ])
  if (history === undefined) return <IdentityUnavailable />
  if (!history) notFound()

  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const settingsHref = `${projectHref}/settings`
  const historyHref = `${settingsHref}/review-history`
  const utcTime = (date: Date) => <time dateTime={date.toISOString()}>
    {format.dateTime(date, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
  </time>

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={settingsHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      <p>{history.projectName}</p>
    </header>
    {history.entries.length ? <ol aria-label={t("title")} className="organisation-list">
      {history.entries.map(entry => <li key={`${entry.contractId}/${entry.revision}`} className="version-row">
        <div className="organisation-title">
          <Link className="stored-project-link" prefetch={false}
            href={`${projectHref}/contracts/${entry.contractId}/versions#snapshot-${entry.snapshotId}`}>
            {entry.snapshotName} · {t("revision", { revision: entry.revision })}
          </Link>
          <span>{t("submittedBy", { author: entry.author })} · {utcTime(entry.submittedAt)}</span>
          <strong>{t(entry.outcome ?? "pending")}</strong>
          {entry.decidedBy && entry.decidedAt && <span>
            {t("decidedBy", { author: entry.decidedBy })} · {utcTime(entry.decidedAt)}
          </span>}
        </div>
      </li>)}
    </ol> : <p>{t(cursor ? "noEarlier" : "empty")}</p>}
    {(cursor || history.next) && <nav aria-label={t("pagination")} className="flex flex-wrap gap-4">
      {cursor && <Link className="stored-project-link" href={historyHref}>{t("latest")}</Link>}
      {history.next && <Link className="stored-project-link" href={`${historyHref}?${new URLSearchParams({
        before: `${history.next.contractId}/${history.next.revision}`,
      })}`} prefetch={false}>{t("earlier")}</Link>}
    </nav>}
  </IdentityShell>
}
