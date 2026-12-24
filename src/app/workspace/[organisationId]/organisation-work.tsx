// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import type { listBrokenLinks } from "@/server/broken-links"
import type { listOpenClauseFlags } from "@/server/open-clause-flags"
import type { openOrganisationDraftingQuestions } from "@/server/open-drafting-questions"
import type { pendingOrganisationSnapshotReviews } from "@/server/pending-snapshot-reviews"

const attentionLimit = 6

// null means the role has no such list. undefined means the list failed to load.
type Work = {
  reviews: Awaited<ReturnType<typeof pendingOrganisationSnapshotReviews>> | undefined
  questions: Awaited<ReturnType<typeof openOrganisationDraftingQuestions>> | undefined
  flags: Awaited<ReturnType<typeof listOpenClauseFlags>> | null | undefined
  links: Awaited<ReturnType<typeof listBrokenLinks>> | null | undefined
}

type Attention = {
  projectId: string; project: string; contractId: string; title: string
  review?: { snapshotId: string; revision: number; submittedByViewer: boolean }
  flags: string[]
  links: { clause: string }[]
  questions: number
}

export function attentionByContract({ reviews, questions, flags, links }: Work) {
  const contracts = new Map<string, Attention>()
  function entry({ projectId, project, contractId, title }: Pick<Attention, "projectId" | "project" | "contractId" | "title">) {
    const key = `${projectId}/${contractId}`
    const contract = contracts.get(key) ?? { projectId, project, contractId, title, flags: [], links: [], questions: 0 }
    contracts.set(key, contract)
    return contract
  }
  for (const review of reviews ?? []) entry(review).review = review.snapshots[0]
  for (const flag of flags ?? []) entry(flag).flags.push(flag.id)
  for (const draft of links ?? []) entry(draft).links = draft.links
  for (const draft of questions ?? []) entry(draft).questions = draft.questions.length
  return [...contracts.values()]
}

export async function OrganisationWork({ organisationId, work, attention, contracts }: {
  organisationId: string; work: Work; attention: Attention[]; contracts: number
}) {
  const t = await getTranslations("organisationOverview")
  const workspace = `/workspace/${organisationId}`
  const { reviews, questions, flags, links } = work
  const counts = [
    { label: t("reviews"), href: workspace + "/reviews", count: reviews && reviews.length },
    { label: t("flags"), href: workspace + "/questions#open-clause-flags", count: flags && flags.length },
    { label: t("links"), href: workspace + "/questions#broken-links",
      count: links && links.reduce((total, draft) => total + draft.links.length, 0) },
    { label: t("questions"), href: workspace + "/questions",
      count: questions && questions.reduce((total, draft) => total + draft.questions.length, 0) },
  ].filter(item => item.count !== null)
  const incomplete = counts.some(item => item.count === undefined)

  return <>
    <ul className="overview-counts" aria-label={t("counts")}>
      {counts.map(({ label, href, count }) => <li key={label}>
        {count === undefined ? <p role="status">{label} <strong>{t("unavailable")}</strong></p>
          : <Link href={href} prefetch={false}>{label} <strong>{count}</strong></Link>}
      </li>)}
      <li><p>{t("contracts")} <strong>{contracts}</strong></p></li>
    </ul>
    {counts.length > 0 && <section className="workspace-projects" aria-labelledby="attention-title">
      <h2 id="attention-title">{t("attention")}</h2>
      {attention.length > 0 && <ul className="attention-list">
        {attention.slice(0, attentionLimit).map(({ projectId, project, contractId, title, review, flags, links, questions }) => {
          const contract = `${workspace}/projects/${projectId}/contracts/${contractId}`
          return <li key={contract}>
            <p><strong>{title}</strong><span>{project}</span></p>
            <ul aria-label={title}>
              {review && <li><Link className="work-reason" data-kind="reviews" prefetch={false}
                href={`${contract}/versions#snapshot-${review.snapshotId}`}>
                {t(review.submittedByViewer ? "ownReview" : "review", { revision: review.revision })}
              </Link></li>}
              {flags.length > 0 && <li><Link className="work-reason" data-kind="flags" prefetch={false}
                href={`${contract}/notes#note-${flags[0]}`}>{t("flagCount", { count: flags.length })}</Link></li>}
              {links.length > 0 && <li><Link className="work-reason" data-kind="flags" prefetch={false}
                href={`${contract}?${new URLSearchParams({ clause: links[0].clause })}`}>{t("linkCount", { count: links.length })}</Link></li>}
              {questions > 0 && <li><Link className="work-reason" prefetch={false} href={contract}>
                {t("questionCount", { count: questions })}
              </Link></li>}
            </ul>
          </li>
        })}
      </ul>}
      {attention.length > attentionLimit && <p className="projects-empty">{t("more", { count: attention.length - attentionLimit })}</p>}
      {incomplete ? <p role="status">{t("incomplete")}</p>
        : !attention.length && <p className="projects-empty">{t("nothing")}</p>}
    </section>}
  </>
}
