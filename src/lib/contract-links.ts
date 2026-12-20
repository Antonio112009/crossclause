// SPDX-License-Identifier: AGPL-3.0-only
import { isClauseId, type ClauseId } from "./contract.ts"

export type ContractLinkTarget = { revision?: number; clause?: ClauseId; note?: string; marker?: number }
type LinkQuery = { revision?: string | string[]; clause?: string | string[]; note?: string | string[]; marker?: string | string[] }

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

export function parseContractLink(query: LinkQuery): ContractLinkTarget | null {
  const revision = query.revision === undefined ? undefined : contractRevisionNumber(query.revision)
  if (revision === null || (query.clause !== undefined && !isClauseId(query.clause))) return null
  const note = query.note
  if (note !== undefined && (!revision || !query.clause || typeof note !== "string" || !notePattern.test(note))) return null
  const marker = query.marker === undefined ? undefined : contractRevisionNumber(query.marker)
  if (marker === null || (marker !== undefined && (!revision || !query.clause || note))) return null
  return { revision, clause: query.clause, ...(note && { note }), ...(marker !== undefined && { marker }) }
}

export function contractLink(path: string, target: ContractLinkTarget = {}) {
  const query = new URLSearchParams()
  if (target.revision !== undefined) query.set("revision", String(target.revision))
  if (target.clause !== undefined) query.set("clause", target.clause)
  if (target.note !== undefined) query.set("note", target.note)
  if (target.marker !== undefined) query.set("marker", String(target.marker))
  return query.size ? path + "?" + query.toString() : path
}

export function proposalHistoryLink(href: string, clause: ClauseId, revision: number, number: number) {
  return contractLink(href + "/proposals", { clause, revision }) + "&proposal=" + number + "#proposal-" + number
}

export function draftingAnswerRationaleLink(path: string, answer: { revision: number; clause: ClauseId; question: string; id: string }) {
  const rationale = contractLink(path + "/rationale", { revision: answer.revision, clause: answer.clause })
  return rationale + "&" + new URLSearchParams({ question: answer.question, answer: answer.id })
}

export function contractContinuation(value: unknown) {
  if (typeof value !== "string" || value.length > 300 || !contractPath.test(value.split("?", 1)[0])) return undefined
  const destination = new URL(value, localOrigin)
  if (destination.origin !== localOrigin || destination.hash ||
    [...destination.searchParams.keys()].some(key => key !== "revision" && key !== "clause" && key !== "note" && key !== "marker")) return undefined
  const revisions = destination.searchParams.getAll("revision")
  const clauses = destination.searchParams.getAll("clause")
  const notes = destination.searchParams.getAll("note")
  const markers = destination.searchParams.getAll("marker")
  if (revisions.length > 1 || clauses.length > 1 || notes.length > 1 || markers.length > 1) return undefined
  const target = parseContractLink({ revision: revisions[0], clause: clauses[0], note: notes[0], marker: markers[0] })
  return target ? contractLink(destination.pathname, target) : undefined
}

export function workspaceContinuation(value: unknown) {
  const contract = contractContinuation(value)
  if (contract) return contract
  if (typeof value !== "string") return undefined
  return new RegExp(`^/workspace(?:/${uuid}(?:/security)?)?$`).test(value) ? value : undefined
}

export function signInLocation(page: "sign-in" | "sign-in/second-factor", destination?: string) {
  return destination ? `/${page}?${new URLSearchParams({ next: destination })}` : "/" + page
}
