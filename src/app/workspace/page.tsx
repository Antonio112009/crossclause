// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowRight, Shield, ShieldCheck } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { accountIdentity } from "@/app/_identity"
import { listOrganisations, organisationNameLimit } from "@/server/organisations"
import { countOpenClauseFlags } from "@/server/open-clause-flags"
import { openOrganisationDraftingQuestions } from "@/server/open-drafting-questions"
import { recentOrganisationActivity } from "@/server/organisation-activity"
import { pendingOrganisationSnapshotReviews } from "@/server/pending-snapshot-reviews"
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
    if (organisation.role !== "owner" || organisation.isolated) return { ...organisation, activity: null, questions: null, flags: null, reviews: null }
    const scope = { actorId, organisationId: organisation.id }
    const [activity, questions, flags, reviews] = await Promise.all([
      recentOrganisationActivity(pool, scope, "home").catch(() => undefined),
      openOrganisationDraftingQuestions(pool, scope, "home").catch(() => undefined),
      countOpenClauseFlags(pool, scope).catch(() => undefined),
      pendingOrganisationSnapshotReviews(pool, scope, "home").catch(() => undefined),
    ])
    const questionCount = questions == null ? questions : questions.reduce((total, draft) => total + draft.questions.length, 0)
    return { ...organisation, activity, questions: questionCount, flags, reviews: reviews == null ? reviews : reviews.length }
  }))
  return <RecheckOnRestore><IdentityShell wide language={locale} actions={<>
    <span className="identity-account">{identity.actor.name}</span>
    <SignOutButton label={t("signOut")} failureLabel={t("signOutFailed")} />
  </>}>
    <h1 className="home-heading">{t("heading")}</h1>
    <div className="home-layout">
      <div className="home-main">
        {cards.length ? <ul className="organisation-list home-organisations">
          {cards.map(organisation => <li key={organisation.id}>
            <Link href={"/workspace/" + organisation.id} className="organisation-link" prefetch={false}>
              <span className="file-icon home-initial" aria-hidden="true">{Array.from(organisation.name)[0]}</span>
              <span className="organisation-title">
                <strong>{organisation.name}</strong>
                <span className="role-label">{t(`roles.${organisation.role}`)}</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <div className="home-workload">
              {typeof organisation.reviews === "number" ? <Link data-waiting={organisation.reviews > 0}
                href={`/workspace/${organisation.id}/reviews`} prefetch={false}>
                {t("reviewCount", { count: organisation.reviews })}
              </Link> : organisation.reviews === undefined && <p role="status">{t("reviewsUnavailable")}</p>}
              {typeof organisation.questions === "number" ? <Link data-waiting={organisation.questions > 0}
                href={`/workspace/${organisation.id}/questions`} prefetch={false}>
                {t("questionCount", { count: organisation.questions })}
              </Link> : organisation.questions === undefined && <p role="status">{t("questionsUnavailable")}</p>}
              {typeof organisation.flags === "number" ? <Link data-waiting={organisation.flags > 0}
                href={`/workspace/${organisation.id}/questions#open-clause-flags`} prefetch={false}>
                {t("flagCount", { count: organisation.flags })}
              </Link> : organisation.flags === undefined && <p role="status">{t("flagsUnavailable")}</p>}
            </div>
            {organisation.activity !== null && <RecentActivity organisationId={organisation.id} activity={organisation.activity ?? null} compact />}
          </li>)}
        </ul> : <section className="identity-card organisation-empty">
          <h2>{t("empty")}</h2>
        </section>}
        <section className="home-create" aria-labelledby="new-organisation">
          <h2 id="new-organisation">{t("newOrganisation")}</h2>
          <NameForm action={addOrganisation.bind(null, randomUUID())} label={t("organisationName")}
            createLabel={t(identity.factorConfirmed ? "create" : "createTrial")} pendingLabel={t("creating")} nameLimit={organisationNameLimit} />
        </section>
      </div>
      <section className="home-account" aria-labelledby="account-settings">
        <h2 id="account-settings">{t("account")}</h2>
        {identity.factorConfirmed
          ? <p className="home-security"><ShieldCheck size={18} aria-hidden="true" />{t("secondFactorOn")}</p>
          : <Link href="/sign-in/second-factor" className="home-security"><Shield size={18} aria-hidden="true" />{t("setUpSecondFactor")}</Link>}
        <InterfaceLanguageForm key={locale} locale={locale} label={language("label")} apply={language("apply")} saving={language("saving")} />
      </section>
    </div>
  </IdentityShell></RecheckOnRestore>
}
