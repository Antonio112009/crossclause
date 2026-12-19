// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getLocale, getTranslations } from "next-intl/server"

const sections = {
  isolation: { id: "isolation-history", cursor: "beforeIsolation" },
  twoFactor: { id: "two-factor-history", cursor: "beforeTwoFactor" },
} as const

type PolicyEvent = {
  version: number
  previous: boolean
  authorId: string
  authorName: string | null
  changedAt: Date
}

export async function PolicyHistory({ path, kind, before, history }: {
  path: string
  kind: keyof typeof sections
  before: { beforeIsolation: string | null; beforeTwoFactor: string | null }
  history?: { events: PolicyEvent[]; earlier: number | null }
}) {
  const section = sections[kind]
  const [locale, t] = await Promise.all([getLocale(), getTranslations("organisationSecurity")])
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" })
  const titleId = section.id + "-title"
  function pageLink(cursor: number | null) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...before, [section.cursor]: cursor })) {
      if (value !== null) query.set(key, String(value))
    }
    return path + (query.size ? "?" + query : "") + "#" + section.id
  }

  return <section className="workspace-projects" id={section.id} aria-labelledby={titleId}>
    <h2 id={titleId}>{t(`${kind}History`)}</h2>
    {!history ? <p>{t(`${kind}HistoryUnavailable`)}</p> : history.events.length ? <ol className="organisation-list">
      {history.events.map(event => <li className="version-row access-event" key={event.version}>
        <div className="organisation-title">
          <strong>{t(event.previous ? `${kind}TurnedOff` : `${kind}TurnedOn`)}</strong>
          <span>{t("historyVersion", { version: event.version })} ·{" "}
            <time dateTime={event.changedAt.toISOString()}>{timestamp.format(event.changedAt)} UTC</time></span>
          {event.authorName && <span>{event.authorName}</span>}
        </div>
        <details>
          <summary>{t("historyEventDetails")}</summary>
          <dl>
            <dt>{t("historyAuthorId")}</dt><dd>{event.authorId}</dd>
          </dl>
        </details>
      </li>)}
    </ol> : <p>{t(`${kind}HistoryEmpty`)}</p>}
    {(before[section.cursor] || history?.earlier) && <div className="flex flex-wrap gap-3">
      {before[section.cursor] && <Link href={pageLink(null)} className="stored-project-link" prefetch={false}>
        {t(`${kind}Latest`)}
      </Link>}
      {history?.earlier && <Link href={pageLink(history.earlier)} className="stored-project-link" prefetch={false}>
        {t(`${kind}Earlier`)}
      </Link>}
    </div>}
  </section>
}
