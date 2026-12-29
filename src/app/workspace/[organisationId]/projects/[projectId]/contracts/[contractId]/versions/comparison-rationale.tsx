// SPDX-License-Identifier: AGPL-3.0-only
import { getFormatter, getTranslations } from "next-intl/server"
import Link from "next/link"
import type { ClauseId } from "@/lib/contract"
import { contractLink, proposalHistoryLink } from "@/lib/contract-links"
import type { ClauseRationalePreview } from "@/server/clause-rationale"

export async function ComparisonRationale({ href, clause, preview }: {
  href: string; clause: ClauseId; preview: ClauseRationalePreview
}) {
  const [t, proposalText, format] = await Promise.all([getTranslations("clauseRationale"), getTranslations("clauseProposal"), getFormatter()])
  const { revision, present, explained, entries } = preview
  const history = contractLink(href + "/rationale", { clause, revision: present ? revision : revision - 1 })

  return <section className="my-3 border-t pt-3" aria-label={t("title")}>
    <h4>{t("comparisonRevision", { revision })}</h4>
    {!explained && <p className="role-label">{t("missingReason")}</p>}
    {entries.length > 0 && <ul className="discussion-history">
      {entries.map(({ id, outcome, reason, sources, author, recordedAt, origin }) => <li key={id}>
        <p className="discussion-author">{t(`outcome.${outcome}`)} · {author} · <time dateTime={recordedAt.toISOString()}>
          {format.dateTime(recordedAt, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
        </time></p>
        <p className="clause-note-body">{reason}</p>
        {origin && <Link href={proposalHistoryLink(href, clause, origin.revision, origin.number)}>
          {proposalText("number", { number: origin.number })}
        </Link>}
        {sources.length > 0 ? <ul className="list-disc ps-5" aria-label={t("sources")}>
          {sources.map(({ reference, note }, index) => <li key={index} className="break-words">
            <strong>{reference}</strong>{note && <p className="clause-note-body">{note}</p>}
          </li>)}
        </ul> : <p className="discussion-author">{t("judgement")}</p>}
      </li>)}
    </ul>}
    <Link href={history} className="stored-project-link">{t("open")}</Link>
  </section>
}
