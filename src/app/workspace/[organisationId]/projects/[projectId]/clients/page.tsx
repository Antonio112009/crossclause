// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { listOrganisationClients, listProjectClientHistory, listProjectClientLinks } from "@/server/clients"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { projectEventCursor } from "@/server/project-access-events"
import { addClientLink, removeClientLink } from "../../../actions"
import { LinkClientForm } from "./link-client-form"
import { RemoveClientLinkForm } from "./remove-client-link-form"

export default async function ProjectClientsPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId].every(validUuid)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const parent = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!parent) return <IdentityUnavailable />
  const [project, organisation] = parent
  if (!project || !organisation) notFound()
  const owner = organisation.role === "owner"
  const canLink = owner && !project.archivedAt
  const before = projectEventCursor((await searchParams).before)
  const rows = await Promise.all([
    listProjectClientLinks(pool, scope),
    canLink ? listOrganisationClients(pool, scope) : [],
    owner ? listProjectClientHistory(pool, scope, before) : null,
    getTranslations("clientLinks"), getLocale(), getTranslations("projectClients"), getMessages(),
  ]).catch(() => undefined)
  if (!rows) return <IdentityUnavailable />
  const [linked, directory, history, t, locale, text, { projectClients }] = rows
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  const linkedIds = new Set(linked.map(client => client.id))
  const candidates = directory.filter(client => !linkedIds.has(client.id))
  const organisationHref = "/workspace/" + organisationId
  const projectHref = organisationHref + "/projects/" + projectId
  const directoryHref = organisationHref + "/clients"
  const clientsHref = projectHref + "/clients"

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>{text("title")}</h1><p>{organisation.name} · {project.name}</p></header>
    <section className="workspace-projects" aria-labelledby="project-clients-title">
      <h2 id="project-clients-title">{text("linked")}</h2>
      {linked.length ? <ul className="organisation-list">
        {linked.map(({ id, name, associationId }) => <li key={id} id={"client-" + id} className="version-row">
          <div className="organisation-title"><strong>{name}</strong>
            {owner && <Link href={directoryHref + "#client-" + id}>{text("openRecord")}</Link>}
          </div>
          {canLink && <RemoveClientLinkForm label={t("remove", { client: name })}
            confirmation={t("confirmation", { client: name, project: project.name })} submitLabel={t("submit")}
            action={removeClientLink.bind(null, organisationId, projectId, id, randomUUID(), associationId)} />}
        </li>)}
      </ul> : <p className="projects-empty">{text("empty")}</p>}
    </section>
    {canLink && <section className="workspace-projects" aria-labelledby="link-client-title">
      <h2 id="link-client-title">{text("linkHeading")}</h2>
      {candidates.length ? <NextIntlClientProvider messages={{ projectClients }}>
        <LinkClientForm options={candidates} action={addClientLink.bind(null, organisationId, projectId, randomUUID())} />
      </NextIntlClientProvider>
        : <Link className="workspace-back" href={directoryHref}>{text("openDirectory")}</Link>}
    </section>}
    {history && <section className="workspace-projects" aria-labelledby="client-link-history">
      <h2 id="client-link-history">{t("history")}</h2>
      {history.events.length ? <ol className="organisation-list">
        {history.events.map(event => <li key={event.id} className="version-row access-event">
          <div className="organisation-title">
            <strong>{t(event.operation, { client: event.client })}</strong>
            <span>{event.actor} · <time dateTime={event.at.toISOString()}>{date.format(event.at)} UTC</time></span>
          </div>
          <details>
            <summary>{t("details")}</summary>
            <dl className="organisation-title">
              <div><dt>{t("linkId")}</dt><dd>{event.associationId}</dd></div>
              <div><dt>{t("requestId")}</dt><dd>{event.requestId}</dd></div>
            </dl>
          </details>
        </li>)}
      </ol> : <p className="projects-empty">{t("empty")}</p>}
      {before && <Link className="workspace-back" href={clientsHref + "#client-link-history"}>{t("latest")}</Link>}
      {history.earlier && <Link className="workspace-back" href={clientsHref + "?before=" + history.earlier + "#client-link-history"}>
        {t("earlier")}
      </Link>}
    </section>}
  </IdentityShell>
}
