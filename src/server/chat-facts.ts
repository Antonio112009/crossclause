// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ChatRecordRequest } from "../lib/chat-activity.ts"
import type { ChatFact, FactResult } from "../lib/chat-facts.ts"
import { memoryClientLabel } from "../lib/contract-tests.ts"
import { isChatRecordRequest, readChatScope } from "./chat-activity.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"
import { readMemory } from "./party-memory.ts"

export async function chatFacts(pool: Pool, scope: ContractScope, input: ChatRecordRequest): Promise<FactResult | null> {
  if (!documentConversationsEnabled() || !isChatRecordRequest(input)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { conversation, revision } = input
    const anchor = await readChatScope(client, scope, { conversation, revision, scope: "organisation" })
    if (!anchor) return null
    const memory = await readMemory(client, scope)
    if (!memory) return null
    const organisation = anchor.name
    const profiles = new Map(memory.clients.map(entry => [entry.id, memoryClientLabel(entry, memory.clients)]))
    const facts: ChatFact[] = []
    for (const { id, version, clientId, text, kind, updated } of memory.facts) {
      if (input.id && (input.id !== id || input.version !== version)) continue
      const profile = clientId === null ? null : profiles.get(clientId)
      if (profile === undefined) continue
      const fact = { id, version, client: profile, text, kind, updated }
      if (input.id) return { organisation, fact }
      facts.push(fact)
    }
    return input.id ? null : { organisation, facts }
  }, "snapshot")
}
