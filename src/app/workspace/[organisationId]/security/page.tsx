// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { signInLocation } from "@/lib/contract-links"
import { readOrganisation } from "@/server/organisations"
import { listOrganisationIsolationEvents } from "@/server/organisation-isolation"
import { projectEventCursor } from "@/server/project-access-events"
import { readOrganisationTwoFactor } from "@/server/organisation-two-factor"
import { saveOrganisationTwoFactor } from "./actions"
import { PolicyForm } from "./policy-form"

export default async function OrganisationSecurityPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ beforeIsolation?: string | string[] }>
}) {
  const { organisationId } = await params
  const workspace = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(organisationId, workspace + "/security")
  if (!identity) return <IdentityUnavailable />
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const settings = await Promise.all([readOrganisation(pool, scope), readOrganisationTwoFactor(pool, scope)])
    .catch(() => undefined)
  if (!settings) return <IdentityUnavailable />
  const [organisation, policy] = settings
  if (organisation?.role !== "owner" || !policy) notFound()
  const before = projectEventCursor((await searchParams).beforeIsolation)
  const history = await listOrganisationIsolationEvents(pool, scope, before).catch(() => undefined)
  const [locale, t] = await Promise.all([getLocale(), getTranslations("organisationSecurity")])
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" })
  const historyUrl = workspace + "/security#isolation-history"
  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <section className="workspace-projects" aria-labelledby="two-factor-policy-title">
      <h2 id="two-factor-policy-title">{t("twoFactor")}</h2>
      <p role="status">{t(policy.required ? "statusOn" : "statusOff")}</p>
      {identity.factorConfirmed ? <PolicyForm key={policy.version} required={policy.required} field={t("field")}
        on={t("required")} off={t("optional")} save={t("save")} saving={t("saving")}
        action={saveOrganisationTwoFactor.bind(null, organisationId, policy.version)} />
        : <p>{t("verifyFirst")} <Link href={signInLocation("sign-in/second-factor", workspace + "/security")}
          className="stored-project-link">{t("setUp")}</Link></p>}
    </section>
    <section className="workspace-projects" id="isolation-history" aria-labelledby="isolation-history-title">
      <h2 id="isolation-history-title">{t("isolationHistory")}</h2>
      {!history ? <p>{t("isolationHistoryUnavailable")}</p> : history.events.length ? <ol className="organisation-list">
        {history.events.map(event => <li className="version-row access-event" key={event.version}>
          <div className="organisation-title">
            <strong>{t(event.previous ? "isolationTurnedOff" : "isolationTurnedOn")}</strong>
            <span>{t("isolationVersion", { version: event.version })} ·{" "}
              <time dateTime={event.changedAt.toISOString()}>{timestamp.format(event.changedAt)} UTC</time></span>
            {event.authorName && <span>{event.authorName}</span>}
          </div>
          <details>
            <summary>{t("isolationEventDetails")}</summary>
            <dl>
              <dt>{t("isolationAuthorId")}</dt><dd>{event.authorId}</dd>
            </dl>
          </details>
        </li>)}
      </ol> : <p>{t("isolationHistoryEmpty")}</p>}
      <div className="flex flex-wrap gap-3">
        {before && <Link href={historyUrl} className="stored-project-link" prefetch={false}>{t("isolationLatest")}</Link>}
        {history?.earlier && <Link href={`${workspace}/security?beforeIsolation=${history.earlier}#isolation-history`}
          className="stored-project-link" prefetch={false}>{t("isolationEarlier")}</Link>}
      </div>
    </section>
  </IdentityShell>
}
