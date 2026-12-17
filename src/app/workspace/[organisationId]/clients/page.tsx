// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { listOrganisationClients } from "@/server/clients"
import { organisationNameLimit, readOrganisation, validUuid } from "@/server/organisations"
import { addOrganisationClient } from "../actions"

export default async function OrganisationClientsPage({ params }: {
  params: Promise<{ organisationId: string }>
}) {
  const { organisationId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (organisation?.role !== "owner") notFound()
  const clients = await listOrganisationClients(pool, scope).catch(() => null)
  if (!clients) return <IdentityUnavailable />
  const requestId = randomUUID()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={"/workspace/" + organisationId} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro"><h1>Client directory</h1></header>
    <section className="workspace-projects" aria-labelledby="organisation-clients-title">
      <h2 id="organisation-clients-title">Clients in {organisation.name}</h2>
      <NameForm key={requestId} action={addOrganisationClient.bind(null, organisationId, requestId)}
        label="Client name" createLabel="Create client" nameLimit={organisationNameLimit} />
      {clients.length > 0 ? <ul className="organisation-list">
        {clients.map(({ id, name }) => <li key={id} id={"client-" + id} className="version-row">
          <div className="organisation-title">
            <strong>{name}</strong>
            <span>Reference {id.slice(-8)}</span>
          </div>
        </li>)}
      </ul> : <p className="projects-empty">No client records yet.</p>}
    </section>
  </IdentityShell>
}
