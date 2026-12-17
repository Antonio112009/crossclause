// SPDX-License-Identifier: AGPL-3.0-only
import { UsersRound } from "lucide-react"
import type { DraftParticipant } from "@/lib/draft-save"

export function DraftColleagues({ people }: { people: DraftParticipant[] }) {
  if (!people.length) return null

  return <details className="draft-colleagues">
    <summary><UsersRound size={15} aria-hidden="true" />
      <span>{people.length} {people.length === 1 ? "colleague" : "colleagues"}</span>
    </summary>
    <ul className="draft-colleagues-list" aria-label="Connected colleagues" aria-live="polite">
      {people.map(person => <li key={person.id}>
        <strong>{person.name}</strong>
        <span>{person.mode === "editing" ? "Editing" : "Viewing"}</span>
      </li>)}
    </ul>
  </details>
}
