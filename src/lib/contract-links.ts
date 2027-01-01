// SPDX-License-Identifier: AGPL-3.0-only
import { isClauseId, type ClauseId } from "./contract.ts"
import type { ClauseNoteRange } from "./clause-notes.ts"
import { proposalRange } from "./clause-proposals.ts"

export type ContractLinkTarget = { revision?: number; clause?: ClauseId; note?: string; marker?: number; missingReference?: ClauseId; range?: ClauseNoteRange }
const contractQueryKeys = ["revision", "clause", "note", "marker", "missingReference", "from", "to"] as const
export type ContractLinkQuery = Partial<Record<typeof contractQueryKeys[number], string | string[]>>

const uuid = "[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
const notePattern = new RegExp(`^${uuid}$`)
const contractPath = new RegExp(`^/workspace/${uuid}/projects/${uuid}/contracts/${uuid}$`)
const maximumRevision = 2_147_483_647
const localOrigin = "https://crossclause.invalid"

export function contractRevisionNumber(value: unknown) {
  if (typeof value !== "string" || !/^[1-9]\d{0,9}$/.test(value)) return null
  const revision = Number(value)
  return revision <= maximumRevision ? revision : null
}

export function parseContractLink(query: ContractLinkQuery): ContractLinkTarget | null {
  const revision = query.revision === undefined ? undefined : contractRevisionNumber(query.revision)
  if (revision === null || (query.clause !== undefined && !isClauseId(query.clause))) return null
  const note = query.note
  if (note !== undefined && (!revision || !query.clause || typeof note !== "string" || !notePattern.test(note))) return null
  const marker = query.marker === undefined ? undefined : contractRevisionNumber(query.marker)
  if (marker === null || (marker !== undefined && (!revision || !query.clause || note))) return null
  const missingReference = query.missingReference
  if (missingReference !== undefined && (!revision || !query.clause || note || marker || !isClauseId(missingReference))) return null
  if (query.from !== undefined || query.to !== undefined) {
    const range = proposalRange(query.from, query.to)
    if (!range || !revision || !query.clause || note || marker || missingReference) return null
    return { revision, clause: query.clause, range }
  }
  return { revision, clause: query.clause, ...(note && { note }), ...(marker !== undefined && { marker }),
    ...(missingReference && { missingReference }) }
}

export function contractLink(path: string, target: ContractLinkTarget = {}) {
  const query = new URLSearchParams()
  if (target.revision !== undefined) query.set("revision", String(target.revision))
  if (target.clause !== undefined) query.set("clause", target.clause)
  if (target.note !== undefined) query.set("note", target.note)
  if (target.marker !== undefined) query.set("marker", String(target.marker))
  if (target.missingReference !== undefined) query.set("missingReference", target.missingReference)
  if (target.range) {
    query.set("from", String(target.range.from))
    query.set("to", String(target.range.to))
  }
  return query.size ? path + "?" + query.toString() : path
}

export function proposalHistoryLink(href: string, clause: ClauseId, revision: number, number: number) {
  return contractLink(href + "/proposals", { clause, revision }) + "&proposal=" + number + "#proposal-" + number
}

export function draftingAnswerRationaleLink(path: string, answer: { revision: number; clause: ClauseId; question: string; id: string }) {
  const rationale = contractLink(path + "/rationale", { revision: answer.revision, clause: answer.clause })
  return rationale + "&" + new URLSearchParams({ question: answer.question, answer: answer.id })
}

export function draftingAnswerProposalLink(path: string, selection: { clause: ClauseId; revision: number; from: number; to: number },
  answer: { question: string; id: string }) {
  return contractLink(path + "/proposals", { revision: selection.revision, clause: selection.clause }) + "&" + new URLSearchParams({
    from: String(selection.from), to: String(selection.to), question: answer.question, answer: answer.id,
  })
}

export function contractContinuation(value: unknown) {
  if (typeof value !== "string" || value.length > 300 || !contractPath.test(value.split("?", 1)[0])) return undefined
  const destination = new URL(value, localOrigin)
  if (destination.origin !== localOrigin || destination.hash) return undefined
  const seen = new Set<string>()
  for (const key of destination.searchParams.keys()) {
    if (!contractQueryKeys.some(allowed => allowed === key) || seen.has(key)) return undefined
    seen.add(key)
  }
  const target = parseContractLink(Object.fromEntries(destination.searchParams))
  return target ? contractLink(destination.pathname, target) : undefined
}

export function workspaceContinuation(value: unknown) {
  const contract = contractContinuation(value)
  if (contract) return contract
  if (typeof value !== "string") return undefined
  if (new RegExp(`^/workspace/${uuid}/tasks(?:[?](?:job|schedule)=${uuid})?$`).test(value)) return value
  if (new RegExp(`^/workspace/${uuid}/playbooks(?:[?]book=${uuid}(?:&project=${uuid}&agreement=${uuid})?)?$`).test(value)) return value
  const protectedSettings = `(?:/security|/bank-details|/projects/${uuid}/contracts/${uuid}/settings/payment-instructions)?`
  return new RegExp(`^/workspace(?:/${uuid}${protectedSettings})?$`).test(value) ? value : undefined
}

export function signInLocation(page: "sign-in" | "sign-in/second-factor", destination?: string) {
  return destination ? `/${page}?${new URLSearchParams({ next: destination })}` : "/" + page
}
