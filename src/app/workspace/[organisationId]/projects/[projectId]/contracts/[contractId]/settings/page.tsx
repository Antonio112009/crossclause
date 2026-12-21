// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { governingLawName } from "@/lib/governing-law"
import { parseDraftingBrief } from "@/lib/drafting-brief"
import { listProjectClients } from "@/server/clients"
import { canIncludeCompanyBankDetails } from "@/server/company-bank-details"
import { listCompleteCompanyProfiles } from "@/server/company-profile"
import { readContract } from "@/server/contracts"
import { listProjectLetterheads } from "@/server/letterheads"
import { readOrganisation, validUuid } from "@/server/organisations"
import { saveCompanyProfileSelection, saveContractDraftingBrief, saveContractGoverningLaw, saveContractPresentation, saveContractReviewDates } from "../../../actions"
import { CompanyProfileSelectionForm } from "./company-profile-selection-form"
import { DraftingBriefForm } from "./drafting-brief-form"
import { GoverningLawForm } from "./governing-law-form"
import { LetterheadForm } from "./letterhead-form"
import { ReviewDatesForm } from "./review-dates-form"

export default async function ContractSettingsPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()
  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const identity = await workspaceIdentity(organisationId, href + "/settings")
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const contract = await readContract(pool, scope).catch(() => undefined)
  if (contract === undefined) return <IdentityUnavailable />
  if (!contract?.canEdit) notFound()
  const [letterheads, clients, companyProfiles, companyText, { contractLetterhead, marginWarnings }, bankAllowed, bankText] = await Promise.all([
    listProjectLetterheads(pool, scope).catch(() => undefined),
    listProjectClients(pool, scope).catch(() => null),
    readOrganisation(pool, scope)
      .then(organisation => organisation?.role === "owner" ? listCompleteCompanyProfiles(pool, scope) : null)
      .catch(() => undefined),
    getTranslations("contractCompanyProfile"),
    getMessages(),
    canIncludeCompanyBankDetails(pool, scope).catch(() => false),
    getTranslations("bankDetailsInclusion"),
  ])
  const clientNames = clients && [...new Set(clients.flatMap(({ name }) => {
    const validName = parseDraftingBrief({ otherParty: name })?.otherParty
    return validName ? [validName] : []
  }))]

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Back to contract</Link>
    <header className="workspace-intro"><h1>Contract settings</h1><p>{contract.title} · Revision {contract.revision}</p></header>
    <section className="workspace-projects" aria-labelledby="drafting-brief-title">
      <h2 id="drafting-brief-title">Drafting brief</h2>
      <DraftingBriefForm key={contract.revision} brief={contract.draftingBrief} clientNames={clientNames}
        action={saveContractDraftingBrief.bind(null, organisationId, projectId, contractId, randomUUID(), contract.revision)} />
    </section>
    {companyProfiles !== null && <section className="workspace-projects" aria-labelledby="contract-company-title">
      <h2 id="contract-company-title">{companyText("title")}</h2>
      <p>{companyText("purpose")}</p>
      {companyProfiles === undefined ? <p role="status">{companyText("loadFailed")}</p> :
        companyProfiles.length ? <CompanyProfileSelectionForm key={contract.revision} selected={contract.companyProfileVersion}
          label={companyText("field")} open={companyText("open")} save={companyText("save")}
          options={companyProfiles.map(({ legalName, version }) => ({ version, label: companyText("option", { legalName, version }) }))}
          action={saveCompanyProfileSelection.bind(null, organisationId, projectId, contractId, randomUUID(), contract.revision)} />
          : <p>{companyText("noProfiles")} <Link href={"/workspace/" + organisationId + "/profile"}>{companyText("manage")}</Link></p>}
    </section>}
    {bankAllowed && <section className="workspace-projects" aria-labelledby="contract-payment-instructions-title">
      <h2 id="contract-payment-instructions-title">{bankText("title")}</h2>
      <Link href={href + "/settings/payment-instructions"} target="_blank" rel="noopener" prefetch={false}
        className="stored-project-link">{bankText("open")}</Link>
    </section>}
    <section className="workspace-projects" aria-labelledby="governing-law-title">
      <h2 id="governing-law-title">Governing law</h2>
      <p>Current selection · {governingLawName(contract.governingLaw) ?? "To be selected"}</p>
      <GoverningLawForm law={contract.governingLaw} action={saveContractGoverningLaw.bind(null,
        organisationId, projectId, contractId, randomUUID(), contract.revision)} />
    </section>
    <section className="workspace-projects" aria-labelledby="review-dates-heading">
      <h2 id="review-dates-heading">Legal review dates</h2>
      <ReviewDatesForm dates={contract.reviewDates} action={saveContractReviewDates.bind(null,
        organisationId, projectId, contractId, randomUUID(), contract.revision)} />
    </section>
    <section className="workspace-projects" aria-labelledby="contract-layout-title">
      <h2 id="contract-layout-title">Client layout</h2>
      {letterheads ? <NextIntlClientProvider messages={{ contractLetterhead, marginWarnings }}>
        <LetterheadForm key={contract.revision}
          selected={contract.letterhead} letterheads={letterheads} previewHref={href + "/preview"} revision={contract.revision}
          action={saveContractPresentation.bind(null, organisationId, projectId, contractId, randomUUID(), contract.revision)} />
      </NextIntlClientProvider> : <p role="status">Letterheads could not be loaded. Reopen these settings to try again.</p>}
    </section>
  </IdentityShell>
}
