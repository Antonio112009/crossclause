// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { StoredDraft } from "@/lib/draft-save"
import type { LegalBookmarkAction, LegalBookmarkResult } from "@/lib/legal-bookmarks"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { manageLegalBookmarks } from "@/server/legal-bookmarks"
import { validUuid } from "@/server/organisations"

export async function legalBookmarks(target: StoredDraft["agentTarget"], action: LegalBookmarkAction): Promise<LegalBookmarkResult> {
  if (!documentConversationsEnabled()) return { status: "unavailable" }
  if (!target || typeof target !== "object" || Array.isArray(target) ||
      Object.keys(target).some(key => !["organisationId", "projectId", "contractId"].includes(key))) return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "unavailable" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return manageLegalBookmarks(identity.runtime.applicationPool, scope, action).catch(() => ({ status: "unavailable" } as const))
}
