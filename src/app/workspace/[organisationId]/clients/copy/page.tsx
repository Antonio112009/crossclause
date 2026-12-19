// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getLocale, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { Button } from "@/components/ui/button"
import { previewClientNameCopy } from "@/server/client-name-copies"
import { listOrganisations, validUuid } from "@/server/organisations"
import { confirmClientNameCopy } from "../../actions"
import { ConfirmNameCopyForm } from "./confirm-form"

export default async function CopyClientNamePage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ client?: string | string[]; destination?: string | string[] }>
}) {
  const [{ organisationId }, { client, destination }] = await Promise.all([params, searchParams])
  if (!validUuid(organisationId) || typeof client !== "string" || !validUuid(client) ||
    (destination !== undefined && (typeof destination !== "string" || !validUuid(destination)))) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const [locale, t, directoryText, organisations] = await Promise.all([
    getLocale(), getTranslations("clientDirectory.copy"), getTranslations("clientDirectory"),
    listOrganisations(pool, scope.actorId, identity.factorConfirmed).catch(() => null),
  ])
  if (!organisations) return <IdentityUnavailable />
  const shared = organisations.filter(organisation => organisation.role === "owner" && !organisation.isolated)
  const source = shared.find(organisation => organisation.id === organisationId.toLowerCase())
  if (!source) notFound()
  const destinations = shared.filter(organisation => organisation.id !== source.id)
  const preview = destination && destinations.some(item => item.id === destination.toLowerCase())
    ? await Promise.resolve(previewClientNameCopy(pool, scope, client, destination, identity.factorConfirmed)).catch(() => null)
    : null
  const directory = `/workspace/${organisationId}/clients`
  const start = directory + `/copy?${new URLSearchParams({ client })}`

  return <IdentityShell wide language={locale} actions={<SignOutButton />}>
    <Link href={`${directory}#client-${client}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {directoryText("title")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <section className="workspace-projects">
      {preview ? <>
        <dl>
          <dt><strong>{t("source")}</strong></dt><dd>{preview.source.name}</dd>
          <dt><strong>{t("destination")}</strong></dt><dd>{preview.destination.name}</dd>
          <dt><strong>{directoryText("name")}</strong></dt><dd>{preview.name}</dd>
        </dl>
        <p>{t("independent")}</p>
        <ConfirmNameCopyForm label={t("confirm")} pendingLabel={t("pending")} action={confirmClientNameCopy.bind(null, organisationId, {
          clientId: client, destinationId: preview.destination.id, requestId: randomUUID(),
          nameVersion: preview.nameVersion, sourceVersion: preview.source.version, destinationVersion: preview.destination.version,
        })} />
        <Link className="stored-project-link" href={start}>{t("different")}</Link>
      </> : destinations.length ? <form className="identity-form" method="get" action={`${directory}/copy`}>
        <input type="hidden" name="client" value={client} />
        {destination && <p role="status">{t("unavailable")}</p>}
        <div className="identity-input">
          <label htmlFor="destination">{t("destination")}</label>
          <select id="destination" name="destination" defaultValue="" required>
            <option value="" disabled>{t("choose")}</option>
            {destinations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <Button type="submit">{t("preview")}</Button>
      </form> : <p>{t("none")}</p>}
    </section>
  </IdentityShell>
}
