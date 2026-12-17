// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validOrganisationId } from "@/server/organisations"

export default async function OrganisationPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId } = await params
  if (!validOrganisationId(organisationId)) notFound()

  const organisation = await readOrganisation(identity.runtime.applicationPool, {
    actorId: identity.actor.id, organisationId,
  }).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation) notFound()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href="/workspace" className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Organisations</Link>
    <header className="workspace-intro"><h1>{organisation.name}</h1></header>
    <dl className="organisation-facts">
      <div><dt>Your role</dt><dd className="role-label">{organisation.role}</dd></div>
      <div><dt>Isolation</dt><dd>{organisation.isolated ? "On" : "Off"}</dd></div>
    </dl>
  </IdentityShell>
}
