// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { getLocale, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { targetTitle } from "@/lib/contract"
import { signInLocation } from "@/lib/contract-links"
import { canIncludeCompanyBankDetails, readBankDetailsForInclusion } from "@/server/company-bank-details"
import { readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { insertBankDetails } from "./actions"
import { ConfirmBankDetailsForm } from "./confirmation-form"

export default async function PaymentInstructionsPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()

  const settings = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/settings`
  const route = settings + "/payment-instructions"
  const identity = await workspaceIdentity(organisationId, route)
  if (!identity) return <IdentityUnavailable />

  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const allowed = await canIncludeCompanyBankDetails(pool, scope).catch(() => undefined)
  if (allowed === undefined) return <IdentityUnavailable />
  if (!allowed) notFound()

  const [locale, t, home] = await Promise.all([getLocale(), getTranslations("bankDetailsInclusion"), getTranslations("home")])
  const back = <Link href={settings} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {t("back")}</Link>
  const signOut = <SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />
  if (!identity.factorConfirmed) {
    const contract = await readContract(pool, scope, undefined, { requireEdit: true }).catch(() => undefined)
    if (contract === undefined) return <IdentityUnavailable />
    if (!contract) notFound()
    return <IdentityShell wide language={locale} actions={signOut}>
      {back}
      <header className="workspace-intro"><h1>{t("title")}</h1></header>
      <p>{t("verifyFirst")}{" "}
        <Link href={signInLocation("sign-in/second-factor", route)} className="stored-project-link">{t("verify")}</Link>
      </p>
    </IdentityShell>
  }

  const details = await readBankDetailsForInclusion(pool, scope).catch(() => undefined)
  if (details === undefined) return <IdentityUnavailable />
  if (!details) notFound()
  const draft = await readContract(pool, scope, details.revision, { requireEdit: true }).catch(() => undefined)
  if (draft === undefined) return <IdentityUnavailable />
  if (!draft) notFound()

  const outline = clauseOutline(draft.draft)
  const clauses = draft.draft.order.map(id => ({ id, label: `${outline.get(id)?.number}. ${targetTitle(id, draft.draft.clauses)}` }))
  return <IdentityShell wide language={locale} actions={signOut}>
    {back}
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      <p>{t("draft", { title: draft.title, revision: draft.revision })}</p>
    </header>
    <section className="workspace-projects" aria-labelledby="bank-details-preview">
      <h2 id="bank-details-preview">{t("preview")}</h2>
      {details.version && details.instructions ? <>
        <p>{t("version", { number: details.version })}</p>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{details.instructions}</p>
        <ConfirmBankDetailsForm
          action={insertBankDetails.bind(null, organisationId, projectId, contractId, draft.revision, details.version, randomUUID())}
          clauses={clauses} choiceLabel={t("clause")} confirmation={t("confirmation")} submitLabel={t("insert")}
          errors={{ unavailable: t("unavailable"), changed: t("changed") }} route={route} reopen={t("reopen")} />
      </> : <p>{t("empty")}</p>}
    </section>
  </IdentityShell>
}
