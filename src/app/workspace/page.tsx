// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { ArrowRight, Building2 } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { workspaceIdentity } from "@/app/_identity"
import { listOrganisations, organisationNameLimit } from "@/server/organisations"
import { addOrganisation } from "./actions"

export default async function WorkspacePage() {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />

  const organisations = await listOrganisations(identity.runtime.applicationPool, identity.actor.id).catch(() => null)
  if (!organisations) return <IdentityUnavailable />
  return <IdentityShell wide actions={<><span className="identity-account">{identity.actor.name}</span><SignOutButton /></>}>
    <header className="workspace-intro"><h1>Organisations</h1></header>
    <div className="organisation-create">
      <NameForm action={addOrganisation.bind(null, randomUUID())} label="Organisation name"
        createLabel="Create organisation" nameLimit={organisationNameLimit} />
    </div>
    {organisations.length ? <ul className="organisation-list">
      {organisations.map(organisation => <li key={organisation.id}>
        <Link href={"/workspace/" + organisation.id} className="organisation-link">
          <span className="file-icon" aria-hidden="true"><Building2 size={20} /></span>
          <span className="organisation-title">
            <strong>{organisation.name}</strong>
            <span className="role-label">{organisation.role}</span>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </li>)}
    </ul> : <section className="identity-card organisation-empty">
      <h2>No organisations available</h2>
    </section>}
  </IdentityShell>
}
