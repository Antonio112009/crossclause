// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { ArrowRight, Building2 } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { workspaceIdentity } from "@/app/_identity"
import { listOrganisations, organisationNameLimit } from "@/server/organisations"
import { openOrganisationDraftingQuestions } from "@/server/open-drafting-questions"
import { recentOrganisationActivity } from "@/server/organisation-activity"
import { addOrganisation } from "./actions"
import { RecentActivity } from "./[organisationId]/recent-activity"

export default async function WorkspacePage() {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />

  const pool = identity.runtime.applicationPool
  const actorId = identity.actor.id
  const organisations = await listOrganisations(pool, actorId).catch(() => null)
  if (!organisations) return <IdentityUnavailable />
  const cards = await Promise.all(organisations.map(async organisation => {
    if (organisation.role !== "owner" || organisation.isolated) return { ...organisation, activity: null, questions: null }
    const scope = { actorId, organisationId: organisation.id }
    const [activity, questions] = await Promise.all([
      recentOrganisationActivity(pool, scope, "home").catch(() => undefined),
      openOrganisationDraftingQuestions(pool, scope, "home").catch(() => undefined),
    ])
    const questionCount = questions == null ? questions : questions.reduce((total, draft) => total + draft.questions.length, 0)
    return { ...organisation, activity, questions: questionCount }
  }))
  return <IdentityShell wide actions={<><span className="identity-account">{identity.actor.name}</span><SignOutButton /></>}>
    <header className="workspace-intro"><h1>Organisations</h1></header>
    <div className="organisation-create">
      <NameForm action={addOrganisation.bind(null, randomUUID())} label="Organisation name"
        createLabel="Create organisation" nameLimit={organisationNameLimit} />
    </div>
    {cards.length ? <ul className="organisation-list home-organisations">
      {cards.map(organisation => <li key={organisation.id}>
        <Link href={"/workspace/" + organisation.id} className="organisation-link" prefetch={false}>
          <span className="file-icon" aria-hidden="true"><Building2 size={20} /></span>
          <span className="organisation-title">
            <strong>{organisation.name}</strong>
            <span className="role-label">{organisation.role}</span>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
        {typeof organisation.questions === "number" && <Link className="home-drafting-questions stored-project-link"
          href={`/workspace/${organisation.id}/questions`} prefetch={false}>
          {organisation.questions} open drafting {organisation.questions === 1 ? "question" : "questions"}
        </Link>}
        {organisation.questions === undefined && <p className="home-drafting-questions" role="status">Open drafting questions are unavailable.</p>}
        {organisation.activity !== null && <RecentActivity organisationId={organisation.id} activity={organisation.activity ?? null} compact />}
      </li>)}
    </ul> : <section className="identity-card organisation-empty">
      <h2>No organisations available</h2>
    </section>}
  </IdentityShell>
}
