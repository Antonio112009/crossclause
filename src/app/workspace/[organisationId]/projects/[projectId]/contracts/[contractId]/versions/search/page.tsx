// SPDX-License-Identifier: AGPL-3.0-only
import { Search as PageIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { contractRevisionNumber } from "@/lib/contract-links"
import { readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { searchRevision } from "./actions"
import { RevisionSearchForm } from "./revision-search-form"

export default async function RevisionSearch({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ revision?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const revision = contractRevisionNumber((await searchParams).revision)
  if (![organisationId, projectId, contractId].every(validUuid) || revision === null) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const saved = await readContract(identity.runtime.applicationPool, scope, revision).catch(() => undefined)
  if (saved === undefined) return <IdentityUnavailable />
  if (!saved) notFound()
  const contract = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const [locale, t, { revisionSearch }] = await Promise.all([getLocale(), getTranslations("revisionSearch"), getMessages()])
  return <IdentityShell wide language={locale} actions={<SignOutButton />}>
    <Link href={contract + "/versions"} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />{t("heading", { revision })}</h1><p>{saved.title}</p></header>
    <NextIntlClientProvider messages={{ revisionSearch }}>
      <RevisionSearchForm contract={contract} revision={revision}
        action={searchRevision.bind(null, organisationId, projectId, contractId, revision)} />
    </NextIntlClientProvider>
  </IdentityShell>
}
