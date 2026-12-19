// SPDX-License-Identifier: AGPL-3.0-only
import { Columns2 as PageIcon } from "lucide-react"
import { notFound, redirect } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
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

  return <IdentityShell wide actions={<SignOutButton />}>
    <a href={`/workspace/${organisationId}`} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Workspace</a>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />Compare contracts</h1></header>
    <RecheckOnRestore><div className="clause-comparison">
      {comparison.map((source, position) => <section key={source.href} className="clause-comparison-card"
        aria-labelledby={`compared-contract-${position}`}>
        <h2 id={`compared-contract-${position}`}>{source.title}</h2>
        <p>{source.project} · Revision {source.revision}</p>
        <p>{source.law ? `Governing law · ${source.law}` : "Governing law to be selected"}</p>
        <a className="stored-project-link" href={source.href}>Open source revision</a>
        {source.draft.order.map((id, index) => <section className="mt-5" key={id}>
          <h3 className="text-base font-semibold">{index + 1}. {targetTitle(id, source.draft.clauses)}</h3>
          <InspectorPassage body={source.draft.clauses[id]} order={source.draft.order} />
        </section>)}
      </section>)}
    </div></RecheckOnRestore>
  </IdentityShell>
}
