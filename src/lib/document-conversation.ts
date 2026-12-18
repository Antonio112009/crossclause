// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

export type ChatPassage = { clause: ClauseId; revision: number; label: string }
export type ChatMessage = { id: string; role: "user" | "assistant"; text: string; passages?: ChatPassage[] }
export type Conversation = { id: string; name: string; isDefault: boolean; messages: ChatMessage[] }
export type ConversationQuestion = {
  conversation: string
  id: string
  text: string
  revision: number
  clause?: ClauseId
}
