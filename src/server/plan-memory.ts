// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import { createTranslator } from "next-intl"
import type { PoolClient } from "pg"
import english from "../i18n/messages/en-GB.json" with { type: "json" }
import russian from "../i18n/messages/ru.json" with { type: "json" }
import type { ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import type { ClauseId, OrderedDraft } from "../lib/contract.ts"
import type { MemoryFact, TestRef } from "../lib/contract-tests.ts"
import type { ChatPassage } from "../lib/document-conversation.ts"
import { planFactLimit, planMemoryMessages } from "../lib/plan-memory.ts"
import { exact } from "./agent-suggestions.ts"
import { reviewWording } from "./contract-review.ts"
import { listContractTests, lockContractTests } from "./contract-test-store.ts"
import type { ContractScope } from "./contracts.ts"
import { impactTerms } from "./memory-impact-sources.ts"
import { validUuid } from "./organisations.ts"
import { readMemory } from "./party-memory.ts"

type Link = TestRef & { clause: ClauseId; stale: boolean }
type Item = { version: number; kind: MemoryFact["kind"]; words: string[]; links: Link[] }
type Selection = { binding: string; items: Item[] }

function validRef(ref: unknown): ref is TestRef {
  return exact(ref, ["id", "version"]) && typeof ref.id === "string" && validUuid(ref.id) &&
    typeof ref.version === "number" && Number.isInteger(ref.version) && ref.version >= 1 && ref.version <= 2_147_483_647
}

// Resolve only current company entries belonging to this editor. The caller
// uses the binding for approval and rechecks it under the memory lock on save.
export async function resolvePlanMemory(client: PoolClient, scope: ContractScope, refs: unknown,
  lock = false): Promise<Selection | null> {
  if (!Array.isArray(refs) || !refs.length || refs.length > planFactLimit) return null
  const pins = Array.from<unknown>(refs)
  if (!pins.every(validRef) || new Set(pins.map(ref => ref.id.toLowerCase())).size !== pins.length) return null
  const profile = await readMemory(client, scope, lock)
  if (!profile) return null
  // Contract test saves take the same editor lock after pinning memory.
  // Prevent adding a new test anchor as well as changing an existing one.
  if (lock && !await lockContractTests(client, scope)) return null
  const tests = await listContractTests(client, scope)
  const items: Item[] = []
  const binding = createHash("sha256")
  for (const pin of pins) {
    const current = profile.facts.find(entry => entry.clientId === null &&
      entry.id === pin.id.toLowerCase() && entry.version === pin.version)
    if (!current) return null
    const { id, version, kind, updated } = current
    const links = tests.flatMap(test => {
      const matches = test.definition.facts.filter(fact => fact.party === "company" && fact.memory?.id === id)
      if (!matches.length) return []
      return [{ id: test.id, version: test.version, clause: test.definition.clause,
        stale: matches.some(fact => fact.memory!.version !== version) }]
    })
    binding.update(JSON.stringify([id, version, updated, kind, current.text, links]))
    items.push({ version, kind, words: impactTerms({ current }), links })
  }
  return { binding: binding.digest("hex"), items }
}

// Only clause numbers, classifications and counts reach the saved receipt.
// A keyword overlap is a reading suggestion, never evidence of compliance.
export function planMemoryResult(draft: OrderedDraft, request: Pick<ReviewPlanRequest, "revision" | "locale">,
  selection: Selection) {
  const { revision, locale } = request
  const t = createTranslator({ locale, messages: planMemoryMessages[locale] })
  const ct = createTranslator({ locale, messages: (locale === "ru" ? russian : english).contractTests })
  const clauses = reviewWording(draft).map(({ clause, heading, text }, index) => ({
    // Bound the receipt even for deeply nested clauses. Links retain their stable IDs.
    id: draft.order[index], number: clause.length > 24 ? clause.slice(0, 10) + "…" + clause.slice(-10) : clause,
    words: new Set((heading + " " + text).toLowerCase().match(/\p{L}+/gu)),
  }))
  const passages: ChatPassage[] = []
  const lines: string[] = []
  let attention = 0
  const checked = selection.items.length
  for (const [index, { kind, version, links, words }] of selection.items.entries()) {
    const hits = clauses.filter(clause => words.some(word => clause.words.has(word)))
    const stale = links.filter(link => link.stale).length
    if (!hits.length || kind !== "confirmed" || stale) attention++
    const heading = t("label", { index: index + 1, kind: ct(kind), version })
    const numbers = hits.slice(0, 5).map(hit => hit.number).join(", ") + (hits.length > 5 ? " …" : "")
    const linked = clauses.filter(clause => links.some(link => link.clause === clause.id))
    lines.push([heading, hits.length ? t("clauses", { numbers }) : t("none"),
      kind !== "confirmed" && t("conditional"), links.length && t("links", { count: links.length }),
      stale && t("outdated", { count: stale })].filter(Boolean).join("\n"))
    for (const clause of [...linked, ...hits]) {
      if (passages.length === 8) break
      if (!passages.some(item => item.clause === clause.id)) {
        passages.push({ revision, clause: clause.id, label: clause.number })
      }
    }
  }
  const local = { checked, attention }
  return { local, passages, answer: [t("summary", local), ...lines, t("note")].join("\n\n") }
}
