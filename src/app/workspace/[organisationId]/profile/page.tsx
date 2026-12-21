// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getFormatter, getLocale, getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { companyProfileComplete, companyProfileFields } from "@/lib/company-profile"
import { readCompanyProfile } from "@/server/company-profile"
import { readOrganisation, validUuid } from "@/server/organisations"
import { saveOrganisationProfile } from "../actions"
import { companiesHouseKey } from "@/server/companies-house"
import { lookupOrganisationCompany } from "./actions"
import { ProfileForm } from "./profile-form"

export default async function CompanyProfilePage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ version?: string | string[] }>
}) {
  const { organisationId } = await params
  const { version: requested } = await searchParams
  if (!validUuid(organisationId) || (requested !== undefined && (
    typeof requested !== "string" || !/^[1-9]\d{0,9}$/.test(requested) || Number(requested) > 2_147_483_647
  ))) notFound()

  const [identity, locale, t, format, { companyProfile }, home, organisationText] = await Promise.all([
    workspaceIdentity(organisationId), getLocale(), getTranslations("companyProfile"), getFormatter(),
    getMessages(), getTranslations("home"), getTranslations("organisation"),
  ])
  const unavailable = <IdentityUnavailable language={locale} heading={t("unavailableTitle")}
    description={t("unavailableDescription")} />
  if (!identity) return unavailable
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const context = await Promise.all([
    readOrganisation(pool, scope),
    readCompanyProfile(pool, scope, requested === undefined ? null : Number(requested)),
  ]).catch(() => null)
  if (!context) return unavailable
  const [organisation, profile] = context
  if (organisation?.role !== "owner" || (requested !== undefined && !profile)) notFound()
  const workspace = `/workspace/${organisationId}`
  const href = workspace + "/profile"

  return <IdentityShell wide language={locale} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro project-heading">
      <h1>{organisationText("profile")}</h1>
      <Link href={workspace + "/bank-details"} className="stored-project-link" prefetch={false}>{organisationText("bankDetails")}</Link>
    </header>
    <section className="identity-card" aria-label={t("details")}>
      {profile && <p role="status">
        {t("version", { version: profile.version })} · {t(companyProfileComplete(profile) ? "complete" : "draft")} · <time dateTime={profile.createdAt.toISOString()}>
          {format.dateTime(profile.createdAt, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
        </time>
      </p>}
      {requested !== undefined && profile ? <>
        <dl className="organisation-title">
          {companyProfileFields.map(({ name }) => <div key={name}>
            <dt>{t(`fields.${name}`)}</dt>
            <dd className="whitespace-pre-line">{profile[name] || "—"}</dd>
          </div>)}
        </dl>
        <Link className="workspace-back" href={href}>{t("current")}</Link>
      </> : <NextIntlClientProvider messages={{ companyProfile }}>
        <ProfileForm key={profile?.version ?? 0}
          action={saveOrganisationProfile.bind(null, organisationId, profile?.version ?? 0, randomUUID())} initial={profile}
          lookup={companiesHouseKey() ? lookupOrganisationCompany.bind(null, organisationId) : undefined} />
      </NextIntlClientProvider>}
      {profile && profile.version > 1 && <Link className="workspace-back" href={href + "?version=" + (profile.version - 1)}>
        {t("previous")}
      </Link>}
    </section>
  </IdentityShell>
}
