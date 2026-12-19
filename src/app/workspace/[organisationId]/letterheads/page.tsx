// SPDX-License-Identifier: AGPL-3.0-only
import { LetterText as PageIcon } from "lucide-react"
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getFormatter, getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { buttonVariants } from "@/components/ui/button"
import { plainLetterhead } from "@/lib/letterheads"
import { listLetterheads, listLetterheadVersions } from "@/server/letterheads"
import { letterheadLogoDataUrl, resolveClientLogo } from "@/server/letterhead-logo"
import { validUuid, readOrganisation } from "@/server/organisations"
import { saveOrganisationLetterhead } from "./actions"
import { LetterheadDesigner } from "./designer"

export default async function OrganisationLetterheads({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ letterhead?: string | string[]; version?: string | string[] }>
}) {
  const { organisationId } = await params
  const { letterhead: requested, version } = await searchParams
  if (!validUuid(organisationId) || (requested !== undefined && (typeof requested !== "string" || !validUuid(requested))) ||
    (version !== undefined && (!requested || typeof version !== "string" || !/^[1-9]\d{0,9}$/.test(version) ||
      Number(version) > 2_147_483_647))) notFound()

  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (organisation?.role !== "owner") notFound()

  const data = await Promise.all([
    listLetterheads(pool, scope),
    typeof requested === "string" ? listLetterheadVersions(pool, scope, requested) : [],
  ]).catch(() => null)
  if (!data) return <IdentityUnavailable />
  const [letterheads, versions] = data
  const latest = versions[0]
  const saved = version === undefined ? latest : versions.find(item => item.version === Number(version))
  if (requested && !saved) notFound()

  const [logo, t, format, { letterheadDesigner }, home] = await Promise.all([
    resolveClientLogo(pool, scope, saved?.logoSha256).catch(() => null),
    getTranslations("letterheadDesigner"), getFormatter(), getMessages(), getTranslations("home"),
  ])
  if (logo === null) return <IdentityUnavailable />
  const workspace = '/workspace/' + organisationId
  const href = workspace + '/letterheads'
  const selected = saved ? href + "?letterhead=" + saved.id : href
  const readOnly = saved !== latest
  const save = readOnly ? undefined :
    saveOrganisationLetterhead.bind(null, organisationId, saved?.id ?? randomUUID(), saved?.version ?? 0, randomUUID())

  return <IdentityShell wide actions={<SignOutButton label={home("signOut")} />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro project-heading">
      <div><h1><PageIcon aria-hidden="true" className="page-icon" />{t("title")}</h1>{saved && <p>{saved.name} · {t("version", { version: saved.version })}</p>}</div>
      {saved && <Link className={buttonVariants({ variant: "outline" })} href={href}>{t("newLetterhead")}</Link>}
    </header>
    {letterheads.length > 0 && <nav aria-label={t("savedLetterheads")} className="letterhead-links">
      {letterheads.map(item => <Link className={buttonVariants({ variant: "outline" })} key={item.id}
        href={href + "?letterhead=" + item.id} aria-current={saved?.id === item.id ? "page" : undefined}>{item.name}</Link>)}
    </nav>}
    {saved && <section className="letterhead-version-list" aria-label={t("history")}>
      <p>{t.rich("savedAt", { time: () => <time dateTime={saved.createdAt.toISOString()}>
        {format.dateTime(saved.createdAt, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
      </time> })}</p>
      {versions.length > 1 && <nav aria-label={t("versions")} className="letterhead-links">
        {versions.map(item => <Link key={item.version} className={buttonVariants({ variant: "outline" })}
          href={item === latest ? selected : selected + "&version=" + item.version}
          aria-current={item.version === saved.version ? "page" : undefined}>
          {item === latest ? t("currentVersion") : t("version", { version: item.version })}
        </Link>)}
      </nav>}
    </section>}
    <NextIntlClientProvider messages={{ letterheadDesigner }}>
      <LetterheadDesigner key={(saved?.id ?? "new") + ":" + (saved?.version ?? 0)}
        initial={saved ?? { ...plainLetterhead, name: "" }} editing={Boolean(saved)} action={save}
        initialLogo={logo && letterheadLogoDataUrl(logo)} />
    </NextIntlClientProvider>
  </IdentityShell>
}
