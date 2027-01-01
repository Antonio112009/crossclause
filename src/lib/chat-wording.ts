// SPDX-License-Identifier: AGPL-3.0-only
import type { ActivityRequest, ActivityScope } from "./chat-activity.ts"
import type { ClauseId } from "./contract.ts"

export type WordingRequest = ActivityRequest & { query: string }
export type WordingResult = {
  scope: ActivityScope
  name: string
  more: boolean
  items: {
    projectId: string
    project: string
    contractId: string
    title: string
    revision: number
    clause: ClauseId
    heading: string
    snippet: string
  }[]
}

export function asksForWording(text: string) {
  const question = text.trim().toLowerCase().replace(/\s+/g, " ")
  return /^(?:where else did we agree (?:this|that)|где ещ[её] (?:мы так договорились|это упоминается|мы это согласовали))[?.!]?$/.test(question)
}

export function wordingBody({ conversation, revision, scope, query }: WordingRequest) {
  return JSON.stringify({ action: "wording", conversation, revision, scope, query: query.trim() })
}
