// SPDX-License-Identifier: AGPL-3.0-only
import type { NodeKey, ProjectMap, ProjectMapLink } from "./project-link-map.ts"
import { trialPaths, type TrialKind, type TrialRole } from "./wording-trial.ts"

export type LocalFinding = {
  key: NodeKey
  kind: TrialKind
  message: string
  args?: Record<string, string | number>
}

const compact = (text: string) => text.trim().replace(/\s+/gu, " ")
const sentences = (text: string) => compact(text).toLowerCase().split(/(?<=[.!?;]) /u)
const qualified = /\b(?:not|never|unless|except|if|or|instead|before|subject to)\b|(?:^| )(?:не|если|кроме|или|либо|вместо) /u
const actor = /^(?:the )?(supplier|provider|contractor|client|customer|поставщик|исполнитель|клиент|заказчик) /u
const party = (name: string): TrialRole => /^(?:supplier|provider|contractor|поставщик|исполнитель)$/u.test(name) ? "supplier" : "customer"
const required = /^(?:must|shall|will|обязан|должен) /u
const optional = /^(?:may|может|вправе) /u

// Compare an isolated modal substitution. Do not guess whether a reworded
// action is the same obligation or invert the meaning of a prohibition.
function modalChange(before: string, after: string) {
  const subject = before.match(actor)
  if (!subject || !after.startsWith(subject[0]) || qualified.test(before) || qualified.test(after)) return
  const a = before.slice(subject[0].length), b = after.slice(subject[0].length)
  if (required.test(a) && optional.test(b) && a.replace(required, "") === b.replace(optional, "")) {
    return { who: party(subject[1]), mandatory: false }
  }
  if (optional.test(a) && required.test(b) && a.replace(optional, "") === b.replace(required, "")) {
    return { who: party(subject[1]), mandatory: true }
  }
}

// A polarity change only conflicts locally when the other clause repeats
// the very same actor, action and context on the original side.
function duty(sentence: string) {
  const subject = sentence.match(actor)
  if (!subject) return
  const match = sentence.slice(subject[0].length).match(/^(?:(?:must|shall) (not )?|(не )?должен |обязан (не )?)(.+)$/u)
  if (!match || qualified.test(match[4])) return
  return { subject: subject[1], action: match[4].replace(/[.;!]$/u, ""), negative: !!(match[1] || match[2] || match[3]) }
}

function cap(sentence: string) {
  const owner = sentence.match(/^(?:the )?(supplier|provider|contractor|client|customer|each party)['’]s (?:total |aggregate )?liability /u)
    ?? sentence.match(/^(?:совокупная |общая )?ответственность (поставщика|исполнителя|клиента|заказчика|каждой стороны) /u)
  if (!owner) return
  const amount = sentence.match(/(?:limited to|capped at|shall not exceed|ограничена(?: суммой)?|не превышает) ([£$€]\s?\d+(?:,\d{3})*|\d+ ?%)(?![,. ]\d|[\p{L}\d])/u)
  if (!amount || /\b(?:unless|except|if|or|not limited|not capped|million|billion|thousand)\b| (?:не ограничена|если|или|кроме) /u.test(sentence)) return
  const name = owner[1]
  const liable = /^(?:each party|каждой стороны)$/u.test(name) ? "both"
    : /^(?:поставщика|исполнителя)$/u.test(name) ? "supplier" : party(name)
  const value = Number(amount[1].replace(/[, £$€%]/gu, ""))
  if (!Number.isSafeInteger(value)) return
  return { liable, value, display: amount[1], frame: sentence.replace(amount[0], amount[0].replace(/[\d,]+/u, "#")) } as const
}

const delivery = /^(?:deliver|delivers|delivery|install|complete|completion|доставить|поставить|выполнить|завершить|передать товар) /u
const inputs = /^(?:provide|supply|submit|send|grant|provides|supplies|предоставить|прислать|направить|передать) /u
const materials = /\b(?:artwork|materials?|inputs?|specifications?|credentials|access|files?|designs?)\b|материал|макет|доступ|файл|спецификаци/u

function deadline(sentence: string) {
  if (qualified.test(sentence)) return
  const periods = [...sentence.matchAll(/(?<![\p{L}\p{N}.,])(\d{1,5}) (?:(business|working|calendar|рабоч\p{L}*|календарн\p{L}*) )?(?:days?|день|дня|дней)(?!\p{L})/gu)]
  if (periods.length !== 1) return
  const [period] = periods
  const prefix = sentence.slice(0, period.index)
  if (!/(?:^| )(?:within|up to|в течение|в срок до|до) $/u.test(prefix)) return
  const suffix = sentence.slice(period.index + period[0].length)
  const signed = /^ (?:after (?:signature|signing)|of signature|после подписания|с (?:даты|момента|дня) подписания)(?: (?:the agreement|договора))?[.;!]?$/u.test(suffix)
  const subject = prefix.match(actor)
  const action = prefix.replace(actor, "")
  const who = subject && party(subject[1])
  const mandatory = who && (required.test(action) || /^(?:delivers|pays|deletes|reports|provides|обязуется) /u.test(action))
  const verb = action.replace(required, "").replace(optional, "")
  const output = delivery.test(verb) && (!who || (who === "supplier" && mandatory))
  const input = who === "customer" && inputs.test(verb) && materials.test(verb)
  return {
    days: Number(period[1]), display: period[0], signed, output, input, who: mandatory ? who : undefined,
    frame: prefix + "#" + suffix, unit: period[2]?.replace(/^(рабоч|календарн).+$/u, "$1") ?? "",
  }
}

type Clock = NonNullable<ReturnType<typeof deadline>>
type Change = { old: Clock; next: Clock }

// Use the same evidence for the map and the two parties' comparison. Several
// simultaneous edits cannot be attributed to one actor, amount or deadline.
export function localChange(original: string, replacement: string) {
  const saved = sentences(original), proposed = sentences(replacement)
  const changed = saved.findIndex((sentence, i) => sentence !== proposed[i])
  if (changed < 0 || saved.length !== proposed.length ||
      saved.some((sentence, i) => i !== changed && sentence !== proposed[i])) return
  const before = saved[changed], after = proposed[changed]
  const a = cap(before), b = cap(after)
  const old = deadline(before), next = deadline(after)
  return {
    before, after, modal: modalChange(before, after),
    limit: a && b && a.frame === b.frame && a.value !== b.value ? { old: a, next: b } : undefined,
    clock: old && next && old.frame === next.frame && old.unit === next.unit && old.days !== next.days
      ? { old, next } : undefined,
  }
}

// Only flag a newly crossed pair of deadlines on the same explicit clock.
// A dependency alone does not establish that the input is indispensable.
function collision({ old, next }: Change, text: string) {
  if (!next.signed || (!next.input && !next.output)) return
  for (const sentence of sentences(text)) {
    const linked = deadline(sentence)
    if (!linked?.signed || linked.unit !== next.unit) continue
    if (next.output && linked.input && old.days >= linked.days && next.days < linked.days) {
      return { delivery: next.display, input: linked.display }
    }
    if (next.input && linked.output && old.days <= linked.days && next.days > linked.days) {
      return { delivery: linked.display, input: next.display }
    }
  }
}

function followUp(edge: ProjectMapLink | undefined, incoming: boolean, indirect: boolean) {
  if (indirect) return incoming ? "downstream" : "upstream"
  if (edge?.types.includes("exception")) return "exception"
  if (edge?.types.includes("precedence")) return "priority"
  if (edge?.types.includes("definition")) return "definition"
  if (edge?.semantic) return "confirmed"
  return incoming ? "dependent" : "basis"
}

/** A private, synchronous check over the already authorised map. No query or save. */
export function localTrial(map: ProjectMap, root: NodeKey, replacement: string, role: TrialRole): LocalFinding[] {
  const nodes = new Map(map.contracts.flatMap(doc => doc.nodes.map(node => [node.key, node] as const)))
  const source = nodes.get(root)
  if (!source || !replacement.trim() || compact(source.text) === compact(replacement)) return []
  const findings: LocalFinding[] = []
  const broken = new Set(map.unresolved.map(row => row.from))
  const change = localChange(source.text, replacement)
  const clock = change?.clock
  let reversed: ReturnType<typeof duty>
  if (change) {
    const { before, after, modal, limit } = change
    if (modal && modal.mandatory === (modal.who === role)) {
      findings.push({ key: root, kind: "loss", message: modal.mandatory ? "ourDuty" : "theirChoice" })
    }
    const previous = duty(before), revised = duty(after)
    if (previous && revised && previous.subject === revised.subject && previous.action === revised.action &&
        previous.negative !== revised.negative) reversed = previous

    if (limit) {
      const { old: a, next: b } = limit
      const higher = b.value > a.value
      const exposed = a.liable === "both" || (a.liable === role) === higher
      findings.push({ key: root, kind: exposed ? "loss" : "followUp",
        message: exposed ? (higher ? "capHigher" : "capLower") : "capChanged",
        args: { before: a.display, after: b.display } })
    }
    if (clock) {
      const { old, next } = clock
      const shorter = next.days < old.days
      const exposed = next.who && (next.who === role) === shorter
      findings.push({ key: root, kind: exposed ? "loss" : "followUp",
        message: exposed ? (shorter ? "lessTime" : "longerWait") : "periodChanged",
        args: { before: old.display, after: next.display } })
    }
  }
  if (broken.has(root)) findings.push({ key: root, kind: "followUp", message: "broken" })
  const incoming = new Map(map.links.filter(link => link.to === root).map(link => [link.from, link]))
  const outgoing = new Map(map.links.filter(link => link.from === root).map(link => [link.to, link]))
  for (const [key, { direction, via }] of trialPaths(map, root)) {
    const node = nodes.get(key)
    if (!node) continue
    const conflict = clock && collision(clock, node.text)
    if (conflict) findings.push({ key, kind: "conflict", message: "timing", args: conflict })
    else if (reversed && sentences(node.text).some(sentence => {
      const term = duty(sentence)
      return term && term.subject === reversed.subject && term.action === reversed.action && term.negative === reversed.negative
    })) findings.push({ key, kind: "conflict", message: "opposite" })
    else {
      const refers = direction === "incoming"
      const edge = (refers ? incoming : outgoing).get(key)
      const message = broken.has(key) ? "broken" : followUp(edge, refers, via.length > 0)
      findings.push({ key, kind: "followUp", message })
    }
  }
  return findings
}
