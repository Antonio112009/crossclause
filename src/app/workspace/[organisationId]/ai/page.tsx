// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { readAiPolicy } from "@/server/ai-policy"
import { modelCatalogue } from "@/server/model-catalogue"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listProjects } from "@/server/projects"
import { setAiPermissions } from "./actions"
import { OpenAiConnection } from "./openai-connection"
import { PermissionsForm, RevokeForm } from "./permissions-form"

export default async function AiPermissionsPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const identity = await workspaceIdentity(organisationId, `/workspace/${organisationId}/ai`)
  if (!identity) return <IdentityUnavailable />
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (organisation?.role !== "owner") notFound()
  const settings = await Promise.all([readAiPolicy(pool, scope), listProjects(pool, scope)]).catch(() => null)
  if (!settings) return <IdentityUnavailable />
  const [current, projects] = settings
  if (!current) notFound()
  const { policy, version, history, spentPence, reservedPence } = current
  const mixed = policy.provider === "openai" && policy.routes?.choices?.some(id => id.startsWith("compatible-"))
  const [t, locale, { aiPermissions }] = await Promise.all([getTranslations("aiPermissions"), getLocale(), getMessages()])
  const usageText = await getTranslations("aiUsage")
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" })
  const pounds = new Intl.NumberFormat(locale, { style: "currency", currency: "GBP" })
  const usage = { spent: spentPence, reserved: reservedPence, monthLimit: policy.monthlyPence, runLimit: policy.runPence }

  return <WorkspaceShell organisationId={organisationId}>
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      <p className="mt-2 text-[color:var(--soft)]">{t("intro")}</p>
    </header>
    <NextIntlClientProvider messages={{ aiPermissions }}>
      <section aria-label={t("current")} className="rounded-xl border border-border bg-background p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-lg font-semibold text-primary">{t(policy.enabled ? "on" : "off")}</p>
          {policy.enabled && <RevokeForm key={version} action={setAiPermissions.bind(null, organisationId, version, "revoke")} />}
        </div>
        {policy.enabled && <p className="mt-1 text-[color:var(--soft)]">{t("active", { provider: mixed ? t("mixed") : t(`providers.${policy.provider}`) })}</p>}
        <dl className="mt-4 grid grid-cols-2 gap-4 rounded-lg bg-muted p-4 sm:grid-cols-4">
          {Object.entries(usage).map(([label, pence]) => <div key={label}>
            <dt className="text-xs text-[color:var(--soft)]">{t(`usage.${label}`)}</dt>
            <dd className="mt-1 font-semibold tabular-nums wrap-anywhere">{pounds.format(pence / 100)}</dd>
          </div>)}
        </dl>
        <Link href={`/workspace/${organisationId}/ai/usage`} prefetch={false}
          className="stored-project-link mt-3 font-medium">{usageText("title")}</Link>
      </section>
      <PermissionsForm key={version} policy={policy} projects={projects} catalogue={modelCatalogue()}
        action={setAiPermissions.bind(null, organisationId, version, "save")} />
    </NextIntlClientProvider>
    <OpenAiConnection organisationId={organisationId} />
    <section className="workspace-projects" aria-labelledby="ai-history">
      <h2 id="ai-history">{t("history")}</h2>
      {history.length === 0 ? <p>{t("empty")}</p> :
        <ol className="divide-y divide-border rounded-xl border border-border bg-background px-5">
          {history.map(event => <li key={event.version} className="flex flex-wrap items-baseline justify-between gap-x-4 py-3">
            <div className="min-w-0">
              <strong>{t(event.enabled ? "granted" : "revoked", { version: event.version })}</strong>
              <p className="text-xs text-[color:var(--soft)] wrap-anywhere">{t("actor", { id: event.actorId })}</p>
            </div>
            <time dateTime={event.recordedAt.toISOString()}>{timestamp.format(event.recordedAt)} UTC</time>
          </li>)}
        </ol>}
    </section>
  </WorkspaceShell>
}
