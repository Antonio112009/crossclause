// SPDX-License-Identifier: AGPL-3.0-only
import type { LoadChatRecords } from "./chat-activity.ts"
import type { MemoryFact } from "./contract-tests.ts"

export type ChatFact = Pick<MemoryFact, "id" | "version" | "updated" | "kind" | "text"> & { client: string | null }
export type FactResult = { organisation: string } & ({ facts: ChatFact[] } | { fact: ChatFact })
export type LoadFacts = LoadChatRecords<FactResult>
