// SPDX-License-Identifier: AGPL-3.0-only
import { Users as PageIcon } from "lucide-react"
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { listMembershipRevocations, listOrganisationMembers, readOrganisation, validUuid } from "@/server/organisations"
import { projectEventCursor } from "@/server/project-access-events"
import { removeOrganisationMember, restoreRemovedOrganisationMember } from "./actions"
import { MemberAccessForm } from "./member-access-form"

export default async function OrganisationMembersPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const href = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const before = projectEventCursor((await searchParams).before)
  const data = await Promise.all([
    readOrganisation(pool, scope), listOrganisationMembers(pool, scope), listMembershipRevocations(pool, scope, before),
  ]).catch(() => undefined)
  if (!data) return <IdentityUnavailable />
  const [organisation, members, history] = data
  if (organisation?.role !== "owner" || !members.length) notFound()
  const [locale, t, home] = await Promise.all([getLocale(), getTranslations("organisation"), getTranslations("home")])
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

  return <IdentityShell wide language={locale} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />{t("members")}</h1></header>
    <section className="workspace-projects overflow-x-auto" aria-label={t("members")}>
      <table className="w-full text-left text-sm" aria-label={t("members")}>
        <thead><tr className="border-b">
          <th scope="col" className="p-2">{t("memberName")}</th>
          <th scope="col" className="p-2">{t("memberRole")}</th>
          <th scope="col" className="p-2">{t("memberJoined")}</th>
          <th scope="col" className="p-2">{t("memberAccess")}</th>
        </tr></thead>
        <tbody>{members.map(member => <tr key={member.id} className="border-b">
          <th scope="row" className="p-2 font-medium [overflow-wrap:anywhere]">{member.name}</th>
          <td className="p-2 capitalize">{home(`roles.${member.role}`)}</td>
          <td className="p-2"><time dateTime={member.joinedAt.toISOString()}>{date.format(member.joinedAt)}</time></td>
          <td className="p-2">{member.role !== "owner" && <MemberAccessForm variant="destructive"
            action={removeOrganisationMember.bind(null, organisationId, member.id, member.version, randomUUID())}
            label={t("memberRemove", { name: member.name })} confirmation={t("memberConfirm", { name: member.name })}
            submitLabel={t("memberRemoveSubmit")} failure={t("memberRemoveFailed")} />}</td>
        </tr>)}</tbody>
      </table>
    </section>
    <section className="workspace-projects" aria-labelledby="membership-history-title" id="membership-history">
      <h2 id="membership-history-title">{t("memberHistory")}</h2>
      {history.events.length ? <ol className="organisation-list">
        {history.events.map(event => <li className="version-row access-event" key={event.id}>
          <div className="organisation-title">
            <strong>{t("memberRemoved", { name: event.affected })}</strong>
            <span>{home(`roles.${event.role}`)} · {event.actor} ·{" "}
              <time dateTime={event.at.toISOString()}>{timestamp.format(event.at)} UTC</time></span>
          </div>
          <details>
            <summary>{t("memberEventDetails")}</summary>
            <dl className="organisation-title">
              <div><dt>{t("memberOwnerId")}</dt><dd>{event.actorId}</dd></div>
              <div><dt>{t("memberAccountId")}</dt><dd>{event.affectedId}</dd></div>
              <div><dt>{t("memberJoined")}</dt><dd>{timestamp.format(event.joinedAt)} UTC</dd></div>
              <div><dt>{t("memberRequestId")}</dt><dd>{event.requestId}</dd></div>
            </dl>
          </details>
          {event.restoredAt ? <div className="organisation-title">
            <strong>{t("memberRestored")}</strong>
            <span>{event.restoredBy} ·{" "}
              <time dateTime={event.restoredAt.toISOString()}>{timestamp.format(event.restoredAt)} UTC</time></span>
            <details>
              <summary>{t("memberRestorationDetails")}</summary>
              <dl className="organisation-title">
                <div><dt>{t("memberOwnerId")}</dt><dd>{event.restoredById}</dd></div>
                <div><dt>{t("memberRequestId")}</dt><dd>{event.restorationRequestId}</dd></div>
              </dl>
            </details>
          </div> : <MemberAccessForm variant="default"
            action={restoreRemovedOrganisationMember.bind(null, organisationId, event.id, randomUUID())}
            label={t("memberRestore", { name: event.affected })}
            confirmation={t("memberRestoreConfirm", { name: event.affected })}
            submitLabel={t("memberRestoreSubmit")} failure={t("memberRestoreFailed")} />}
        </li>)}
      </ol> : <p className="projects-empty">{t("memberHistoryEmpty")}</p>}
      {before && <Link className="workspace-back" href={href + "/members#membership-history"}>{t("memberEventsLatest")}</Link>}
      {history.earlier && <Link className="workspace-back" href={href + "/members?before=" + history.earlier + "#membership-history"}>
        {t("memberEventsEarlier")}
      </Link>}
    </section>
  </IdentityShell>
}
