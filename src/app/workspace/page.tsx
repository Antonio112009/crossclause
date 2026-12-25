// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowRight, ChevronDown, Lock, Plus, Shield, ShieldCheck, UserRound } from "lucide-react"
import { HomePopover } from "@/components/home-popover"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { buttonVariants } from "@/components/ui/button"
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
    if (organisation.role !== "owner") return { ...organisation, activity: null, questions: null, flags: null, reviews: null }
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
  return <RecheckOnRestore><IdentityShell wide language={locale} actions={
    <HomePopover className="home-account" variant="ghost" title={t("account")} label={`${identity.actor.name}, ${t("account")}`}
      trigger={<><UserRound data-icon="inline-start" aria-hidden="true" /><span className="identity-account">{identity.actor.name}</span><ChevronDown data-icon="inline-end" aria-hidden="true" /></>}>
      {identity.factorConfirmed && <p className="home-security"><ShieldCheck size={18} aria-hidden="true" />{t("secondFactorOn")}</p>}
      {!identity.factorConfirmed && <p className="home-security"><Shield size={18} aria-hidden="true" />{t("secondFactorOff")}</p>}
      <InterfaceLanguageForm key={locale} locale={locale} label={language("label")} apply={language("apply")} saving={language("saving")} />
      <SignOutButton label={t("signOut")} failureLabel={t("signOutFailed")} />
    </HomePopover>
  }>
    <div className="home-heading">
      <h1>{t("heading")}</h1>
      <HomePopover className="home-create" title={t("newOrganisation")}
        trigger={<><Plus data-icon="inline-start" aria-hidden="true" />{t("newOrganisation")}</>}>
        <NameForm action={addOrganisation.bind(null, randomUUID())} label={t("organisationName")}
          createLabel={t(identity.factorConfirmed ? "create" : "createTrial")} pendingLabel={t("creating")} nameLimit={organisationNameLimit} />
      </HomePopover>
    </div>
    {!identity.factorConfirmed && <section className="home-reminder" aria-labelledby="second-factor-reminder">
      <Shield size={20} aria-hidden="true" />
      <div>
        <h2 id="second-factor-reminder">{t("protectAccount")}</h2>
        <p>{t("protectAccountHelp")}</p>
      </div>
      <Link className={buttonVariants()} href="/sign-in/second-factor">{t("setUpSecondFactor")}</Link>
    </section>}
    {cards.length ? <ul className="home-organisations">
      {cards.map(organisation => {
        const waiting = [
          { count: organisation.reviews, href: "reviews", label: "reviewCount", unavailable: "reviewsUnavailable" },
          { count: organisation.questions, href: "questions", label: "questionCount", unavailable: "questionsUnavailable" },
          { count: organisation.flags, href: "questions#open-clause-flags", label: "flagCount", unavailable: "flagsUnavailable" },
        ] as const
        return <li key={organisation.id}>
          <Link href={"/workspace/" + organisation.id} className="organisation-link" prefetch={false}>
            <span className="file-icon home-initial" aria-hidden="true">{Array.from(organisation.name)[0]}</span>
            <span className="organisation-title">
              <strong>{organisation.name}</strong>
              <span className="home-role">
                <span className="role-label">{t(`roles.${organisation.role}`)}</span>
                {organisation.isolated && <span className="home-isolated"><Lock size={13} aria-hidden="true" />{t("isolated")}</span>}
              </span>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          {organisation.role === "owner" && <div className="home-workload">
            {waiting.map(({ count, href, label, unavailable }) => count == null
              ? <p key={label} role="status">{t(unavailable)}</p>
              : count > 0 && <Link key={label} href={`/workspace/${organisation.id}/${href}`} prefetch={false}>{t(label, { count })}</Link>)}
            {waiting.every(({ count }) => count === 0) && <p className="home-clear">{t("nothingWaiting")}</p>}
          </div>}
          {organisation.role === "owner" && <RecentActivity organisationId={organisation.id} activity={organisation.activity ?? null} compact />}
        </li>
      })}
    </ul> : <section className="identity-card organisation-empty">
      <h2>{t("empty")}</h2>
    </section>}
  </IdentityShell></RecheckOnRestore>
}
