// SPDX-License-Identifier: AGPL-3.0-only
import { localChange } from "./wording-local.ts"
import type { Protection } from "./wording-options.ts"
import type { TrialRole } from "./wording-trial.ts"

export type LocalParty = { level: Protection; message: string; args?: Record<string, string | number> }
type Parties = Record<TrialRole, LocalParty>

function both(level: Protection, message: string, args?: LocalParty["args"]): Parties {
  const effect = { level, message, ...(args && { args }) }
  return { supplier: effect, customer: effect }
}

function tradeOff(favoured: TrialRole, gain: string, cost: string, args?: LocalParty["args"]): Parties {
  const stronger: LocalParty = { level: "stronger", message: gain, ...(args && { args }) }
  const weaker: LocalParty = { level: "weaker", message: cost, ...(args && { args }) }
  return favoured === "supplier" ? { supplier: stronger, customer: weaker } : { supplier: weaker, customer: stronger }
}

const other = (party: TrialRole) => party === "supplier" ? "customer" : "supplier"

// Stay with simple exchanges. A duty to terminate, reject a claim or pay a
// third party, for example, need not benefit the other party to this contract.
function performance(sentence: string) {
  if (/\b(?:and|third party|third-party|subcontractor|unless|except|without)\b| (?:и|треть\p{L}*|без|субподрядчик\p{L}*) /u.test(sentence)) return false
  return /^(?:the )?\p{L}+ (?:(?:may|must|shall|will) )?(?:pay|deliver|supply|provide|complete|refund|repair|replace|return)s? /u.test(sentence) ||
    /^\p{L}+ (?:может|вправе|обязан|должен|обязуется) (?:оплатить|уплатить|поставить|доставить|передать|передавать|предоставить|выполнить|завершить|вернуть|заменить) /u.test(sentence)
}

function exitRight(sentence: string) {
  const match = sentence.match(/^(either party|each party|(?:the )?(?:supplier|provider|contractor|client|customer))( may terminate(?: (?:the|this) agreement)? on (?:written )?notice[.;]?)$/u)
    ?? sentence.match(/^(каждая сторона|любая сторона|исполнитель|поставщик|клиент|заказчик)( (?:вправе|может) расторгнуть договор по (?:письменному )?уведомлению[.;]?)$/u)
  if (!match) return
  const holder = /(?:party|сторона)$/u.test(match[1]) ? "both"
    : /(?:customer|client|клиент|заказчик)$/u.test(match[1]) ? "customer" : "supplier"
  return { holder, terms: match[2] } as const
}

/** Compare each party to its own starting position, independently of whom the editor represents. */
export function localProtection(original: string, replacement: string): Parties {
  if (original.trim() && original.trim() === replacement.trim()) return both("unchanged", "unchanged")
  const change = localChange(original, replacement)
  if (!change) return both("uncertain", "unknown")
  const { before, after, limit, clock, modal } = change
  if (limit) {
    const { old, next } = limit
    const higher = next.value > old.value
    const args = { before: old.display, after: next.display }
    if (old.liable === "both") return both("mixed", higher ? "bothHigher" : "bothLower", args)
    return higher ? tradeOff(other(old.liable), "moreRecovery", "moreExposure", args)
      : tradeOff(old.liable, "lessExposure", "lessRecovery", args)
  }
  if (clock?.next.who && performance(after)) {
    const { old, next } = clock
    const args = { before: old.display, after: next.display }
    return next.days < old.days ? tradeOff(other(clock.next.who), "earlier", "lessTime", args)
      : tradeOff(clock.next.who, "moreTime", "later", args)
  }
  if (modal && performance(after)) {
    return modal.mandatory ? tradeOff(other(modal.who), "promise", "duty")
      : tradeOff(modal.who, "discretion", "noPromise")
  }
  const a = exitRight(before), b = exitRight(after)
  if (a && b && a.terms === b.terms && a.holder !== b.holder) {
    if (b.holder !== "both") return tradeOff(b.holder, "soleExit", "noExit")
    if (a.holder !== "both") return tradeOff(other(a.holder), "sharedExit", "sharedRisk")
  }
  return both("uncertain", "unknown")
}
