// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseNumber } from "@/lib/clause-hierarchy"
import { useTranslations } from "next-intl"
import { UsersRound } from "lucide-react"
import type { DraftParticipant } from "@/lib/draft-save"

export function DraftColleagues({ people, locations, showCursors, setShowCursors }: {
  people: DraftParticipant[]
  locations: ReadonlyMap<string, ClauseNumber>
  showCursors: boolean
  setShowCursors: (value: boolean) => void
}) {
  const t = useTranslations("editorStatus")
  const text = useTranslations("contractEditor")
  if (!people.length) return null

  return <details className="draft-colleagues">
    <summary><UsersRound size={15} aria-hidden="true" />
      <span>{t("colleagues", { count: people.length })}</span>
    </summary>
    <div className="draft-colleagues-list">
      <ul aria-label={t("connected")} aria-live="polite">
        {people.map(person => <li key={person.id}>
          <strong>{person.name}</strong>
          <span>{t(person.mode)}
            {locations.has(person.id) && <small className="draft-cursor-location">{text("clause", { number: locations.get(person.id)! })}</small>}
          </span>
        </li>)}
      </ul>
      <label className="draft-cursor-toggle">
        <input type="checkbox" checked={showCursors} onChange={event => setShowCursors(event.target.checked)} />
        {t("cursors")}
      </label>
    </div>
  </details>
}
