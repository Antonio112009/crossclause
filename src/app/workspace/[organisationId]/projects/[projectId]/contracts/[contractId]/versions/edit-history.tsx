// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"
import { sample, targetTitle } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import type { listContractEditGroups } from "@/server/contract-edit-history"

export async function ContractEditHistory({ history, contractHref, versionsHref, actorId, before, compare, against }: {
  history: Awaited<ReturnType<typeof listContractEditGroups>>
  contractHref: string
  versionsHref: string
  actorId: string
  before?: number
  compare?: number
  against?: number
}) {
  const [locale, t] = await Promise.all([getLocale(), getTranslations("editHistory")])
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  const historyHref = versionsHref + "?history=edits"
  return <section className="workspace-projects" aria-labelledby="edit-history-title">
    <h2 id="edit-history-title">{t("open")}</h2>
    <Link className="workspace-back" href={versionsHref + "#version-history-title"}>{t("individual")}</Link>
    {history.groups.length ? <ul className="organisation-list">
      {history.groups.map(group => {
        const previous = group.firstRevision - 1
        const source = group.restoredFrom ?? group.undoesRevision
        const clause = group.clauseId && (group.clauseTitle ?? targetTitle(group.clauseId, sample))
        const title = source !== null ? t(group.restoredFrom !== null ? "restored" : "reversed", { revision: source }) :
          group.proposalBatch ? t("acceptedProposals") :
          group.setting ? t(`settings.${group.setting}`) :
          clause ? group.bankDetails ? t("bankDetails", { clause }) : clause : t("document")
        const single = group.firstRevision === group.lastRevision
        const label = single ? t("revision", { number: group.lastRevision }) :
          t("range", { first: group.firstRevision, last: group.lastRevision })
        const comparison = historyHref + "&compare=" + previous + "&against=" + group.lastRevision +
          (before ? "&before=" + before : "") + "#version-comparison-title"
        return <li className="version-row" key={group.lastRevision}>
          <div className="organisation-title">
            <strong>{source === null ? title :
              <Link className="stored-project-link" href={contractLink(contractHref, { revision: source })}>{title}</Link>}
            </strong>
            <span>{label} · {group.authorId === actorId ? t("you", { name: group.authorName }) : group.authorName} · {t("origin")}</span>
            <span><time dateTime={group.firstSavedAt.toISOString()}>{date.format(group.firstSavedAt)} UTC</time>
              {!single && <> – <time dateTime={group.lastSavedAt.toISOString()}>{date.format(group.lastSavedAt)} UTC</time></>}
            </span>
          </div>
          <div className="version-actions">
            <Link href={comparison} aria-current={compare === previous && against === group.lastRevision ? "location" : undefined}
              aria-label={t("comparison", { before: previous, last: group.lastRevision })}>{t("changes")}</Link>
          </div>
        </li>
      })}
    </ul> : <p className="projects-empty">{t("empty")}</p>}
    {(before || history.olderThan) && <nav className="revision-navigation" aria-label={t("pages")}>
      {before && <Link href={historyHref + "#edit-history-title"}>{t("newest")}</Link>}
      {history.olderThan && <Link href={historyHref + "&before=" + history.olderThan + "#edit-history-title"}>{t("older")}</Link>}
    </nav>}
  </section>
}
