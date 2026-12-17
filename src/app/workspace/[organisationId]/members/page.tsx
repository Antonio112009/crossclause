// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { listOrganisationMembers, readOrganisation, validUuid } from "@/server/organisations"

export default async function OrganisationMembersPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const href = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const data = await Promise.all([readOrganisation(pool, scope), listOrganisationMembers(pool, scope)]).catch(() => undefined)
  if (!data) return <IdentityUnavailable />
  const [organisation, members] = data
  if (organisation?.role !== "owner" || !members.length) notFound()
  const [locale, t, home] = await Promise.all([getLocale(), getTranslations("organisation"), getTranslations("home")])
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" })

  return <IdentityShell wide language={locale} actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1>{t("members")}</h1></header>
    <section className="workspace-projects" aria-label={t("members")}>
      <table className="w-full text-left text-sm" aria-label={t("members")}>
        <thead><tr className="border-b">
          <th scope="col" className="p-2">{t("memberName")}</th>
          <th scope="col" className="p-2">{t("memberRole")}</th>
          <th scope="col" className="p-2">{t("memberJoined")}</th>
        </tr></thead>
        <tbody>{members.map(member => <tr key={member.id} className="border-b">
          <th scope="row" className="p-2 font-medium [overflow-wrap:anywhere]">{member.name}</th>
          <td className="p-2 capitalize">{home(`roles.${member.role}`)}</td>
          <td className="p-2"><time dateTime={member.joinedAt.toISOString()}>{date.format(member.joinedAt)}</time></td>
        </tr>)}</tbody>
      </table>
    </section>
  </IdentityShell>
}
