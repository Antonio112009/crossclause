// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import type { Pool } from "pg"
import { getTranslations } from "next-intl/server"
import { ArrowRight, ClipboardCheck, FilePenLine, Flag, MessageCircleQuestion } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import type { OrganisationScope } from "@/server/organisations"
import { countOpenClauseFlags } from "@/server/open-clause-flags"
import { openOrganisationDraftingQuestions } from "@/server/open-drafting-questions"
import { recentOrganisationActivity } from "@/server/organisation-activity"
import { pendingOrganisationSnapshotReviews } from "@/server/pending-snapshot-reviews"

export async function loadSummary(pool: Pool, scope: OrganisationScope, location: "home" | "workspace") {
  const [activity, questions, flags, reviews] = await Promise.all([
    recentOrganisationActivity(pool, scope, location).catch(() => undefined),
    openOrganisationDraftingQuestions(pool, scope, location).catch(() => undefined),
    countOpenClauseFlags(pool, scope, location).catch(() => undefined),
    pendingOrganisationSnapshotReviews(pool, scope, location).catch(() => undefined),
  ])
  const questionCount = questions == null ? questions : questions.reduce((total, draft) => total + draft.questions.length, 0)
  return { activity, questions: questionCount, flags, reviews: reviews == null ? reviews : reviews.length }
}

export async function WorkSummary({ base, summary }: {
  base: string
  summary: Awaited<ReturnType<typeof loadSummary>>
}) {
  const t = await getTranslations("home")
  const latest = summary.activity?.[0]
  const queues = [
    { count: summary.reviews, label: "reviewCount", error: "reviewsUnavailable", path: "/reviews", Icon: ClipboardCheck },
    { count: summary.questions, label: "questionCount", error: "questionsUnavailable", path: "/questions", Icon: MessageCircleQuestion },
    { count: summary.flags, label: "flagCount", error: "flagsUnavailable", path: "/questions#open-clause-flags", Icon: Flag },
  ] as const
  return <>
    <div className="desk-queues">
      {queues.map(({ count, label, error, path, Icon }) => count === null ? null : count === undefined
        ? <p key={label} role="status">{t(error)}</p>
        : <Link key={label} href={base + path} prefetch={false}>
          <Icon size={17} aria-hidden="true" />
          <span>{t.rich(label, { count, amount: value => <strong>{value}</strong> })}</span>
        </Link>)}
    </div>
    {latest && <div className="desk-resume">
      <FilePenLine size={17} aria-hidden="true" />
      <span>{t("latest", { title: latest.title })}</span>
      <Link prefetch={false} href={base + "/projects/" + latest.projectId + "/contracts/" + latest.contractId}
        className={buttonVariants({ variant: "outline", size: "sm" })}>
        {t("openDraft")}<ArrowRight data-icon="inline-end" />
      </Link>
    </div>}
  </>
}
