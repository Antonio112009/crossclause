// SPDX-License-Identifier: AGPL-3.0-only
import { Columns2 as PageIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { InspectorPassage } from "@/components/inspector-passage"
import { SignOutButton } from "@/components/identity-forms"
import { comparePassageWording } from "@/lib/clause-wording-diff"
import { contractLink } from "@/lib/contract-links"
import { parseClauseSource, readClauseComparison } from "@/server/clause-comparison"
import { validUuid } from "@/server/organisations"

export default async function ClauseComparisonPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ left?: string | string[]; right?: string | string[] }>
}) {
  const { organisationId } = await params
  const query = await searchParams
  const left = parseClauseSource(query.left)
  const right = parseClauseSource(query.right)
  if (!validUuid(organisationId) || !left || !right) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />

  const root = `/workspace/${organisationId}`
  const comparison = await readClauseComparison(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    [left, right]).catch(() => undefined)
  if (comparison === undefined) return <IdentityUnavailable />
  if (comparison === null) notFound()
  const [first, second] = comparison
  const difference = comparePassageWording(first, second)
  const [t, reviewText] = await Promise.all([getTranslations("clauseComparison"), getTranslations("workspaceSearch.reviewStatus")])

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={root + "/search"} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {t("back")}</Link>
    <header className="workspace-intro">
      <h1><PageIcon aria-hidden="true" className="page-icon" />{t("title")}</h1>
      <p>{t(`wording.${difference.state}`)}</p>
    </header>
    <div className="clause-comparison">
      {comparison.map((source, position) => <section key={position} className="clause-comparison-card"
        aria-labelledby={`comparison-source-${position}`}>
        <h2 id={`comparison-source-${position}`}>{source.heading}</h2>
        <p>{source.project} · {source.contract}</p>
        <p>{t("source", { revision: source.revision, law: source.law ?? t("lawPending") })}</p>
        {source.approval && <p>{reviewText(source.approval)}</p>}
        <InspectorPassage body={source.body} order={source.order}
          highlights={difference.state === "highlighted" ? difference.highlights[position] : undefined} />
        <Link className="stored-project-link" href={contractLink(`${root}/projects/${source.projectId}/contracts/${source.contractId}`, source)}>
          {t("openSource")}
        </Link>
      </section>)}
    </div>
  </IdentityShell>
}
