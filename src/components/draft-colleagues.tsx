// SPDX-License-Identifier: AGPL-3.0-only
import type { DraftParticipant } from "@/lib/draft-save"

export function DraftColleagues({ people, locations, showCursors, setShowCursors }: {
  people: DraftParticipant[]
  locations: ReadonlyMap<string, number>
  showCursors: boolean
  setShowCursors: (value: boolean) => void
}) {
  if (!people.length) return null

  return <details className="draft-colleagues">
    <summary><span className="participant-stack" aria-hidden="true">
        {people.slice(0, 3).map(person => <span key={person.id} title={person.name}>
          {person.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase()}
        </span>)}
      </span>
      <span>{people.length} {people.length === 1 ? "colleague" : "colleagues"}</span>
    </summary>
    <div className="draft-colleagues-list">
      <ul aria-label="Connected colleagues" aria-live="polite">
        {people.map(person => <li key={person.id}>
          <strong>{person.name}</strong>
          <span>{person.mode === "editing" ? "Editing" : "Viewing"}
            {locations.has(person.id) && <small className="draft-cursor-location">Clause {locations.get(person.id)}</small>}
          </span>
        </li>)}
      </ul>
      <label className="draft-cursor-toggle">
        <input type="checkbox" checked={showCursors} onChange={event => setShowCursors(event.target.checked)} />
        Show collaborator cursors
      </label>
    </div>
  </details>
}
