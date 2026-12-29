// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { OwnedWorkspaceSearch } from "@/components/owned-workspace-search"
import { validUuid } from "@/server/organisations"
import { listOwnedSearchOrganisations } from "@/server/owned-workspace-search"
import { recheckSearchAcrossOwnOrganisations, searchAcrossOwnOrganisations } from "./actions"

export default async function OwnedOrganisationsSearchPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const originId = organisationId.toLowerCase()
  const identity = await workspaceIdentity(originId)
  if (!identity) return <IdentityUnavailable />

  const scope = { organisationId: originId, actorId: identity.actor.id }
  const organisations = await listOwnedSearchOrganisations(identity.runtime.applicationPool, scope, identity.factorConfirmed)
    .catch(() => undefined)
  if (organisations === undefined) return <IdentityUnavailable />
  if (!organisations) notFound()

  const [t, { workspaceSearch }] = await Promise.all([
    getTranslations("workspaceSearch"), getMessages(),
  ])
  return <WorkspaceShell organisationId={organisationId}>
    <Link href={`/workspace/${originId}/search`} className="workspace-back">{t("ownedBack")}</Link>
    <header className="workspace-intro">
      <h1>{t("acrossOrganisations")}</h1>
      <p>{t("ownedScope")}</p>
    </header>
    <NextIntlClientProvider messages={{ workspaceSearch }}>
      <OwnedWorkspaceSearch current={originId} organisations={organisations}
        action={searchAcrossOwnOrganisations.bind(null, originId)}
        recheck={recheckSearchAcrossOwnOrganisations.bind(null, originId)} />
    </NextIntlClientProvider>
  </WorkspaceShell>
}
