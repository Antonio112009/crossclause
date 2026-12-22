// SPDX-License-Identifier: AGPL-3.0-only
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { InspectorPassage } from "@/components/inspector-passage"
import { targetTitle } from "@/lib/contract"
import { contractComparisonHref, readContractTab } from "@/lib/contract-tabs"
import { readContractComparison } from "@/server/contract-tabs"
import { validUuid } from "@/server/organisations"
import { RecheckOnRestore } from "@/components/recheck-on-restore"

export default async function ContractComparisonPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ left?: string | string[]; right?: string | string[] }>
}) {
  const { organisationId } = await params
  const query = await searchParams
  const left = readContractTab(query.left, organisationId)
  const right = readContractTab(query.right, organisationId)
  if (!validUuid(organisationId) || !left || !right) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />

  const comparison = await readContractComparison(identity.runtime.applicationPool,
    { organisationId, actorId: identity.actor.id }, [left, right]).catch(() => undefined)
  if (comparison === undefined) return <IdentityUnavailable />
  if (!comparison) notFound()
  if (comparison[0].href !== query.left || comparison[1].href !== query.right) {
    redirect(contractComparisonHref(organisationId, comparison[0].href, comparison[1].href))
  }

  const [t, text] = await Promise.all([getTranslations("organisationCompare"), getTranslations("clauseComparison")])
  return <IdentityShell wide actions={<SignOutButton />}>
    <a href={`/workspace/${organisationId}`} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {t("workspace")}</a>
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <RecheckOnRestore><div className="clause-comparison">
      {comparison.map((source, position) => <section key={source.href} className="clause-comparison-card"
        aria-labelledby={`compared-contract-${position}`}>
        <h2 id={`compared-contract-${position}`}>{source.title}</h2>
        <p>{source.project} · {t("revision", { revision: source.revision })}</p>
        <p>{source.law ? t("law", { law: source.law }) : text("lawPending")}</p>
        <a className="stored-project-link" href={source.href}>{text("openSource")}</a>
        {[...clauseOutline(source.draft).values()].map(({ id, number }) => <section className="mt-5" key={id}>
          <h3 className="text-base font-semibold">{number}. {targetTitle(id, source.draft.clauses)}</h3>
          <InspectorPassage body={source.draft.clauses[id]} order={clauseOutline(source.draft)} />
        </section>)}
      </section>)}
    </div></RecheckOnRestore>
  </IdentityShell>
}
