// SPDX-License-Identifier: AGPL-3.0-only
import { Contact as PageIcon } from "lucide-react"
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getLocale, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { listClientDirectory } from "@/server/clients"
import { organisationNameLimit, readOrganisation, validUuid } from "@/server/organisations"
import { addOrganisationClient, saveOrganisationClientName } from "../actions"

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
  const clients = await listClientDirectory(pool, scope).catch(() => null)
  if (!clients) return <IdentityUnavailable />
  const requestId = randomUUID()
  const [locale, t, format] = await Promise.all([getLocale(), getTranslations("clientDirectory"), getFormatter()])
  const workspace = "/workspace/" + organisationId

  return <IdentityShell wide language={locale} actions={<SignOutButton />}>
    <Link href={workspace} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />{t("title")}</h1></header>
    <section className="workspace-projects" aria-labelledby="organisation-clients-title">
      <h2 id="organisation-clients-title">{t("organisationClients", { organisation: organisation.name })}</h2>
      <NameForm key={requestId} action={addOrganisationClient.bind(null, organisationId, requestId)}
        label={t("name")} createLabel={t("create")} nameLimit={organisationNameLimit} />
      {clients.length > 0 ? <ul className="organisation-list">
        {clients.map(({ id, name, projects, version, history }) => <li key={id} id={"client-" + id} className="version-row">
          <div className="organisation-title">
            <strong>{name}</strong>
            <span>{t("reference", { reference: id.slice(-8) })}</span>
            {projects.length > 0 ? <ul className="version-actions" aria-label={t("linkedProjects")}>
              {projects.map(project => <li key={project.id}>
                <Link href={`${workspace}/projects/${project.id}/clients#client-${id}`} prefetch={false}>{project.name}</Link>
                {project.archived && <span className="role-label"> · {t("archived")}</span>}
              </li>)}
            </ul> : <span>{t("emptyProjects")}</span>}
            <details>
              <summary>{t("rename")}</summary>
              <NameForm key={version} action={saveOrganisationClientName.bind(null, organisationId, id, version, randomUUID())}
                label={t("newName")} createLabel={t("saveName")} pendingLabel={t("savingName")}
                initialName={name} nameLimit={organisationNameLimit} />
            </details>
            {history.length > 0 && <details>
              <summary>{t("nameHistory")}</summary>
              <ol>
                {history.map(change => <li key={change.version}>
                  {t("nameChange", { previous: change.previousName, name: change.name, actor: change.actorName })}
                  {" · "}<time dateTime={change.changedAt}>{format.dateTime(new Date(change.changedAt), {
                    dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
                  })} UTC</time>
                </li>)}
              </ol>
            </details>}
          </div>
        </li>)}
      </ul> : <p className="projects-empty">{t("empty")}</p>}
    </section>
  </IdentityShell>
}
