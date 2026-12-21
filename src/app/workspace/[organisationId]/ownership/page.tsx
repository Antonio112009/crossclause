// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { getFormatter, getLocale, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { signInLocation } from "@/lib/contract-links"
import { listOwnershipTransfers, openOwnershipTransfer } from "@/server/organisation-ownership"
import { listOrganisationMembers, readOrganisation, validUuid } from "@/server/organisations"
import { MemberAccessForm } from "../members/member-access-form"
import { decideOrganisationOwnership, offerOrganisationOwnership } from "./actions"
import { OwnershipOfferForm } from "./offer-form"

export default async function OrganisationOwnershipPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const workspace = `/workspace/${organisationId}`
  const route = workspace + "/ownership"
  const identity = await workspaceIdentity(organisationId, route)
  if (!identity) return <IdentityUnavailable />

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const filters = await searchParams
  const before = typeof filters.before === "string" && validUuid(filters.before) ? filters.before : null
  const [organisation, offer] = await Promise.all([readOrganisation(pool, scope), openOwnershipTransfer(pool, scope)])
    .catch(() => [undefined, undefined] as const)
  if (organisation === undefined) return <IdentityUnavailable />
  const owner = organisation?.role === "owner"
  if (!organisation || (!owner && (!offer || offer.recipientId !== scope.actorId))) notFound()

  const [locale, t, home, format] = await Promise.all([
    getLocale(), getTranslations("organisationOwnership"), getTranslations("home"), getFormatter(),
  ])
  const members = owner && !offer && identity.factorConfirmed ? await listOrganisationMembers(pool, scope).catch(() => null) : []
  const history = owner ? await listOwnershipTransfers(pool, scope, before).catch(() => null) : null
  const showTime = (date: Date) => <time dateTime={date.toISOString()}>
    {format.dateTime(date, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
  </time>
  const recipients = members?.filter(member => member.role !== "owner").map(member => ({
    value: [member.id, member.version, member.roleEvent].join(":"),
    label: `${member.name} · ${home(`roles.${member.role}`)}`,
  }))
  const choices = !offer ? [] : offer.senderId === scope.actorId ? ["withdrawn"] as const
    : offer.recipientId === scope.actorId ? ["accepted", "declined"] as const : []

  return <IdentityShell wide language={locale} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={owner ? workspace + "/members" : workspace} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <section className="workspace-projects" aria-labelledby="ownership-current">
      <h2 id="ownership-current">{t(offer ? "current" : "offer")}</h2>
      {offer && <>
        <p>{t("offered", { sender: offer.sender, recipient: offer.recipient, role: home(`roles.${offer.role}`) })}</p>
        <p>{t("expires")} {showTime(offer.expiresAt)}</p>
      </>}
      {!identity.factorConfirmed ? <p>{t("factorRequired")}{" "}
        <Link href={signInLocation("sign-in/second-factor", route)} className="stored-project-link">{t("verify")}</Link>
      </p> : offer ? <div className="mt-3 flex flex-wrap items-start gap-3">
        {choices.map(decision => <MemberAccessForm key={decision} variant="default"
          action={decideOrganisationOwnership.bind(null, organisationId, offer.id, decision, randomUUID())}
          label={t(`choices.${decision}`)} confirmation={t(`confirm.${decision}`)}
          submitLabel={t(`submit.${decision}`)} failure={t("failed")} />)}
      </div> : recipients?.length ? <OwnershipOfferForm
        action={offerOrganisationOwnership.bind(null, organisationId, randomUUID())}
        recipients={recipients} recipientLabel={t("recipient")}
        confirmation={t("offerConfirm", { sender: identity.actor.name })} submitLabel={t("send")} failure={t("failed")} />
        : <p>{t(recipients ? "noMembers" : "unavailable")}</p>}
    </section>
    {owner && <section className="workspace-projects" aria-labelledby="ownership-history" id="history">
      <h2 id="ownership-history">{t("history")}</h2>
      {history?.events.length ? <ol className="organisation-list">
        {history.events.map(event => <li className="version-row access-event" key={event.id}>
          <div className="organisation-title">
            <strong>{t(`outcome.${event.outcome ?? "expired"}`)}</strong>
            <span>{t("offered", { sender: event.sender, recipient: event.recipient, role: home(`roles.${event.role}`) })}</span>
            <span>{t("offeredAt")} {showTime(event.offeredAt)}</span>
            <span>{t("endedAt")} {showTime(event.decidedAt ?? event.expiresAt)}</span>
          </div>
          <details>
            <summary>{t("details")}</summary>
            <dl className="organisation-title">
              <div><dt>{t("senderId")}</dt><dd>{event.senderId}</dd></div>
              <div><dt>{t("recipientId")}</dt><dd>{event.recipientId}</dd></div>
              <div><dt>{t("offerId")}</dt><dd>{event.id}</dd></div>
              {event.decisionRequestId && <div><dt>{t("decisionId")}</dt><dd>{event.decisionRequestId}</dd></div>}
            </dl>
          </details>
        </li>)}
      </ol> : <p>{t(history ? "emptyHistory" : "unavailable")}</p>}
      {before && <Link className="workspace-back" href={route + "#history"}>{t("latest")}</Link>}
      {history?.earlier && <Link className="workspace-back" href={route + "?before=" + history.earlier + "#history"}>{t("earlier")}</Link>}
    </section>}
  </IdentityShell>
}
