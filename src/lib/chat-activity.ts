// SPDX-License-Identifier: AGPL-3.0-only
export type ActivityScope = "project" | "organisation"
export type ActivityRequest = { conversation: string; scope: ActivityScope; revision: number }
export type ActivityResult = {
  name: string
  scope: ActivityScope
  items: {
    projectId: string
    project: string
    contractId: string
    title: string
    revision: number
    author: string
    savedAt: string
    restoredFrom: number | null
    undoesRevision: number | null
  }[]
}

// Only a whole, unambiguous request may replace a normal local send.
export function activityScope(text: string): ActivityScope | undefined {
  const question = text.trim().toLowerCase().replace(/[?.!]$/, "").replace(/\s+/g, " ")
  const match = /^what(?: has|['’]s)? changed (?:in|across) (?:this |the |our )?(project|organi[sz]ation)$/.exec(question)
    ?? /^(?:show )?(?:recent )?(project|organi[sz]ation) activity$/.exec(question)
  if (match) return match[1] === "project" ? "project" : "organisation"
  const russian = /^(?:что (?:изменилось|нового)|(?:покажи )?(?:последние )?изменения) в (?:этом |этой |нашем |нашей )?(проекте|организации)$/.exec(question)
  if (russian) return russian[1] === "проекте" ? "project" : "organisation"
}

export function activityBody({ conversation, scope, revision }: ActivityRequest) {
  return JSON.stringify({ action: "activity", conversation, scope, revision })
}
