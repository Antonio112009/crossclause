// SPDX-License-Identifier: AGPL-3.0-only
export type ActivityScope = "project" | "organisation"
export type ActivityRequest = { conversation: string; scope: ActivityScope; revision: number }
export type ChatRecordChoice = { id: string; version: number }
export type ChatRecordRequest = Omit<ActivityRequest, "scope"> & (ChatRecordChoice | { id?: never; version?: never })
export type LoadChatRecords<Result> = (input: ChatRecordRequest, signal: AbortSignal) => Promise<Result>

export function chatRecordBody(action: "rules" | "facts", { conversation, revision, id, version }: ChatRecordRequest) {
  return JSON.stringify({ action, conversation, revision, id, version })
}

export type LocalLookup = { action: "activity" | "questions"; scope: ActivityScope }
export type QuestionResult = {
  name: string
  scope: ActivityScope
  drafts: {
    projectId: string
    project: string
    contractId: string
    title: string
    questions: { id: string; label: string; needsReview: boolean }[]
  }[]
}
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

export function localLookup(text: string): LocalLookup | undefined {
  const activity = activityScope(text)
  if (activity) return { action: "activity", scope: activity }
  const question = text.trim().toLowerCase().replace(/[?.!]$/, "").replace(/\s+/g, " ")
  const english = /^(?:(?:what|which) (?:drafting )?questions (?:are (?:still )?open|remain)|(?:show )?open (?:drafting )?questions) (?:in|across) (?:this |the |our )?(project|organi[sz]ation)$/.exec(question)
  if (english) return { action: "questions", scope: english[1] === "project" ? "project" : "organisation" }
  const russian = /^(?:какие вопросы (?:ещ[её] )?(?:открыты|остались|не решены)|(?:покажи )?открытые вопросы|что (?:ещ[её] )?осталось решить) в (?:этом |этой |нашем |нашей )?(проекте|организации)$/.exec(question)
  if (russian) return { action: "questions", scope: russian[1] === "проекте" ? "project" : "organisation" }
}

export function lookupBody({ conversation, action, scope, revision }: ActivityRequest & LocalLookup) {
  return JSON.stringify({ action, conversation, scope, revision })
}
