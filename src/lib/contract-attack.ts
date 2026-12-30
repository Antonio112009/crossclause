// SPDX-License-Identifier: AGPL-3.0-only
export const attackProfiles = ["difficult", "nonPayment", "negotiator", "counsel", "compliance", "neutral", "future"] as const
export type AttackProfile = typeof attackProfiles[number]
export type AttackSetup = {
  profile: AttackProfile
  protectedParty: string
  opponent: string
  /** Stable clause key, resolved to its display number before leaving the server. */
  focus?: string
}

export type Dispute = {
  event: string
  assumption: string
  objective: string
  claim: string
  defence: string
  reply: string
  missingEvidence: string
  counterRisk: string
  compromise: string
  tradeOff: string
}

export const roleLimit = 80

export function validAttackRoles(protectedParty: string, opponent: string) {
  const valid = (name: string) => typeof name === "string" && name.length <= roleLimit &&
    /[\p{L}\p{N}]/u.test(name) && !/[<>\p{C}\p{Zl}\p{Zp}]/u.test(name)
  const key = (name: string) => name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase()
  return valid(protectedParty) && valid(opponent) && key(protectedParty) !== key(opponent)
}
