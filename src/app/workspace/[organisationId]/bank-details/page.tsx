// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { getFormatter, getLocale, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { contractRevisionNumber, signInLocation } from "@/lib/contract-links"
import { bankInstructionsLimit, canReadCompanyBankDetails, listCompanyBankViewChanges, listCompanyBankViewPermissions, readCompanyBankDetails } from "@/server/company-bank-details"
import { readOrganisation, validUuid } from "@/server/organisations"
import { projectEventCursor } from "@/server/project-access-events"
import { MemberAccessForm } from "../members/member-access-form"
import { saveBankDetails, saveBankAccess } from "./actions"
import { BankDetailsForm } from "./details-form"

export default async function CompanyBankDetailsPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ version?: string | string[]; before?: string | string[] }>
}) {
  const { organisationId } = await params
  const filters = await searchParams
  const version = contractRevisionNumber(typeof filters.version === "string" ? filters.version : undefined)
  if (!validUuid(organisationId) || (filters.version !== undefined && !version)) notFound()

  const workspace = `/workspace/${organisationId}`
  const route = workspace + "/bank-details"
  const identity = await workspaceIdentity(organisationId, route)
  if (!identity) return <IdentityUnavailable />

  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  const owner = organisation?.role === "owner"
  if (!organisation || (!owner && version)) notFound()
  const canRead = owner || await canReadCompanyBankDetails(pool, scope).catch(() => undefined)
  if (canRead === undefined) return <IdentityUnavailable />
  if (!canRead) notFound()

  const [locale, t, home, format] = await Promise.all([
    getLocale(), getTranslations("companyBankDetails"), getTranslations("home"), getFormatter(),
  ])
  const baseLink = <Link href={owner ? workspace + "/profile" : workspace} className="workspace-back">
    <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
  </Link>
  const signOut = <SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />
  if (!identity.factorConfirmed) return <IdentityShell wide language={locale} actions={signOut}>
    {baseLink}
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <p>{t("verifyFirst")}{" "}
      <Link href={signInLocation("sign-in/second-factor", route)} className="stored-project-link">{t("verify")}</Link>
    </p>
  </IdentityShell>

  const before = projectEventCursor(filters.before)
  const data = await Promise.all([
    readCompanyBankDetails(pool, scope, version ?? null),
    owner && !version ? listCompanyBankViewPermissions(pool, scope) : [],
    owner && !version ? listCompanyBankViewPermissions(pool, scope, "include") : [],
    owner && !version ? listCompanyBankViewChanges(pool, scope, before) : null,
  ]).catch(() => null)
  if (!data) return <IdentityUnavailable />
  const [details, members, inclusion, history] = data
  const insertionPermissions = new Map(inclusion.map(member => [member.id, member]))
  if (version && !details) notFound()

  function time(date: Date) {
    return <time dateTime={date.toISOString()}>
      {format.dateTime(date, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
    </time>
  }

  return <IdentityShell wide language={locale} actions={signOut}>
    {baseLink}
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <section className="workspace-projects" aria-labelledby="bank-details-heading">
      <h2 id="bank-details-heading">{t(version ? "past" : "current")}</h2>
      {details && <p role="status">{t("version", { number: details.version })} · {time(details.recordedAt)}</p>}
      {owner && !version ? <BankDetailsForm key={details?.version ?? 0}
        action={saveBankDetails.bind(null, organisationId, details?.version ?? 0, randomUUID())}
        initial={details?.instructions ?? ""} limit={bankInstructionsLimit} label={t("instructions")}
        help={t("instructionsHelp", { limit: bankInstructionsLimit })} saveLabel={t("save")}
        errors={{ stale: t("stale"), invalid: t("invalid"), unavailable: t("unavailable") }} />
        : details?.instructions ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{details.instructions}</p> : <p>{t("empty")}</p>}
      {version && <p><Link className="stored-project-link" href={route}>{t("backToCurrent")}</Link></p>}
      {owner && !!details && details.version > 1 && <p>
        <Link className="stored-project-link" href={route + "?version=" + (details.version - 1)} prefetch={false}>
          {t("previousVersion")}
        </Link>
      </p>}
    </section>
    {history && <>
      <section className="workspace-projects" aria-labelledby="bank-details-permissions">
        <h2 id="bank-details-permissions">{t("permissions")}</h2>
        <p>{t("permissionsHelp")}</p>
        {members.length ? <ul className="organisation-list">
          {members.map(member => {
            const permission = insertionPermissions.get(member.id)
            return <li className="version-row access-event" key={member.id}>
              <div className="organisation-title">
                <strong>{member.name}</strong>
                <span>{t(member.allowed ? "mayView" : "mayNotView")}</span>
                {member.role === "editor" && <span>{t(permission?.allowed ? "mayInsert" : "mayNotInsert")}</span>}
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <MemberAccessForm key={"view-" + member.event} variant="default"
                  label={t(member.allowed ? "removeFor" : "allowFor", { name: member.name })}
                  confirmation={t(member.allowed ? "confirmRemove" : "confirmAllow", { name: member.name })}
                  submitLabel={t(member.allowed ? "remove" : "allow")} failure={t("stalePermission")}
                  action={saveBankAccess.bind(null, organisationId, member.id, member.membership, member.event, !member.allowed, "view", randomUUID())} />
                {permission && (member.role === "editor" || permission.allowed) && <MemberAccessForm key={"include-" + permission.event} variant="default"
                  label={t(permission.allowed ? "removeInsertionFor" : "allowInsertionFor", { name: member.name })}
                  confirmation={t(permission.allowed ? "confirmRemoveInsertion" : "confirmAllowInsertion", { name: member.name })}
                  submitLabel={t(permission.allowed ? "removeInsertion" : "allowInsertion")} failure={t("stalePermission")}
                  action={saveBankAccess.bind(null, organisationId, member.id, member.membership, permission.event, !permission.allowed, "include", randomUUID())} />}
              </div>
            </li>
          })}
        </ul> : <p>{t("noMembers")}</p>}
      </section>
      <section className="workspace-projects" aria-labelledby="bank-details-history" id="history">
        <h2 id="bank-details-history">{t("history")}</h2>
        {history.events.length ? <ol className="organisation-list">
          {history.events.map(event => <li className="version-row access-event" key={event.id}>
            <div className="organisation-title">
              <strong>{t(event.permission === "include"
                ? event.allowed ? "insertionAllowed" : "insertionRemoved"
                : event.allowed ? "viewAllowed" : "viewRemoved", { name: event.recipient })}</strong>
              <span>{event.actor} · {time(event.at)}</span>
            </div>
            <details>
              <summary>{t("eventDetails")}</summary>
              <span>{t("request", { id: event.requestId })}</span>
            </details>
          </li>)}
        </ol> : <p>{t("emptyHistory")}</p>}
        {before && <Link className="stored-project-link" href={route + "#history"}>{t("latest")}</Link>}
        {history.earlier && <Link className="stored-project-link" href={route + "?before=" + history.earlier + "#history"}>
          {t("earlier")}
        </Link>}
      </section>
    </>}
  </IdentityShell>
}
