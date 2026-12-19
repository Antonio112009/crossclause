// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowRight, Building2, LayoutDashboard, LockKeyhole, Plus, SlidersHorizontal } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { buttonVariants } from "@/components/ui/button"
import { DeskIllustration } from "@/components/desk-illustration"
import { SignOutButton } from "@/components/identity-forms"
import { WorkspaceFrame } from "@/components/workspace-frame"
import { IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { accountIdentity } from "@/app/_identity"
import { listOrganisations, organisationNameLimit } from "@/server/organisations"
import { loadSummary, WorkSummary } from "./work-summary"
import { addOrganisation } from "./actions"
import { InterfaceLanguageForm } from "./interface-language-form"
import { RecentActivity } from "./[organisationId]/recent-activity"

export default async function WorkspacePage() {
  const identity = await accountIdentity()
  if (!identity) return <IdentityUnavailable />

  const [locale, t, language] = await Promise.all([getLocale(), getTranslations("home"), getTranslations("language")])
  const pool = identity.runtime.applicationPool
  const actorId = identity.actor.id
  const organisations = await listOrganisations(pool, actorId, identity.factorConfirmed).catch(() => null)
  if (!organisations) return <IdentityUnavailable />
  const cards = await Promise.all(organisations.map(async organisation => {
    if (organisation.role !== "owner" || organisation.isolated) return { ...organisation, summary: null }
    const scope = { actorId, organisationId: organisation.id }
    return { ...organisation, summary: await loadSummary(pool, scope, "home") }
  }))
  return <RecheckOnRestore><WorkspaceFrame language={locale} label={t("navigation")}
    navigation={<div className="desk-nav">
      <nav className="frame-links" aria-label={t("work")}>
        <a href="#overview"><LayoutDashboard />{t("overview")}</a>
        <a href="#organisations"><Building2 />{t("heading")}</a>
        <a href="#create"><Plus />{t("add")}</a>
      </nav>
      <div className="frame-preferences">
        <h2><SlidersHorizontal size={16} aria-hidden="true" />{t("preferences")}</h2>
        <InterfaceLanguageForm key={locale} locale={locale} label={language("label")} apply={language("apply")} saving={language("saving")} />
        {!identity.factorConfirmed && <Link href="/sign-in/second-factor" className="stored-project-link">{t("setUpSecondFactor")}</Link>}
      </div>
    </div>} actions={<>
    <span className="identity-account">{identity.actor.name}</span>
    <SignOutButton label={t("signOut")} failureLabel={t("signOutFailed")} />
  </>}>
    <header className="desk-heading" id="overview">
      <div>
        <p>{t("work")}</p>
        <strong>{t("welcome", { name: identity.actor.name })}</strong>
        <span>{t("companyCount", { count: cards.length })}</span>
      </div>
      <DeskIllustration />
    </header>
    <div className="desk-directory" id="organisations">
      <h1>{t("heading")}</h1>
      <a href="#create" className={buttonVariants({ size: "sm" })}><Plus data-icon="inline-start" />{t("add")}</a>
    </div>
    {cards.length ? <ul className="organisation-list home-organisations">
      {cards.map(organisation => {
        const base = "/workspace/" + organisation.id
        return <li key={organisation.id}>
          <Card>
            <CardHeader>
              <Link href={base} className="organisation-link" prefetch={false}>
                <span className="file-icon" aria-hidden="true"><Building2 size={20} /></span>
                <div className="organisation-title">
                  <CardTitle><strong>{organisation.name}</strong></CardTitle>
                  <CardDescription className="role-label">{t(`roles.${organisation.role}`)}</CardDescription>
                </div>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </CardHeader>
            {organisation.isolated && <CardContent><p className="desk-private"><LockKeyhole size={14} aria-hidden="true" />{t("privateActivity")}</p></CardContent>}
            {organisation.summary && <CardContent>
              <WorkSummary base={base} summary={organisation.summary} />
              <RecentActivity organisationId={organisation.id} activity={organisation.summary.activity ?? null} compact />
            </CardContent>}
          </Card>
        </li>
      })}
    </ul> : <section className="identity-card organisation-empty">
      <h2>{t("empty")}</h2>
    </section>}
    <div className="organisation-create" id="create">
      <h2>{t("add")}</h2>
      <NameForm action={addOrganisation.bind(null, randomUUID())} label={t("organisationName")}
        createLabel={t(identity.factorConfirmed ? "create" : "createTrial")} pendingLabel={t("creating")} nameLimit={organisationNameLimit} />
    </div>
  </WorkspaceFrame></RecheckOnRestore>
}
