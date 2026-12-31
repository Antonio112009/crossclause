// SPDX-License-Identifier: AGPL-3.0-only
import { suggestedChatActions } from "./chat-intent.ts"
import type { PlanKind } from "./chat-review-plan.ts"

// Only expand an unqualified request. Extra text may restrict what the author
// wants checked, e.g. “Review the agreement but don't run scenarios”.
function broadReview(goal: string) {
  const request = goal.trim().toLowerCase().replace(/\s+/gu, " ").replace(/[?!.]+$/u, "")
    .replace(/^(?:(?:please|can you|could you|можешь|пожалуйста|давай),? )+/u, "")
  return /^(?:(?:review|check|analyse) (?:the |this |my )?(?:entire |whole )?(?:agreement|contract|document)|full review)$/u.test(request) ||
    /^(?:(?:проверь|проверить|проанализируй) (?:весь |этот )?(?:договор|контракт|документ)(?: целиком)?|полная проверка)$/u.test(request)
}

// This returns editable recommendations only. The server checks access and
// prices the author's final selection separately.
export function suggestReviewSteps(goal: string, canReview: boolean): PlanKind[] {
  if (broadReview(goal)) return canReview ? ["integrity", "scenarios", "review"] : ["integrity", "scenarios"]
  const request = goal.replace(/\bconsistency\b/giu, "conflicts").replace(/согласованност/giu, "противореч")
    .replace(/\bstructure\b/giu, "integrity").replace(/структур/giu, "целостност")
  const allowed = new Set(["checks", "scenarios"])
  if (canReview) allowed.add("review").add("attack")
  const actions = suggestedChatActions(request, allowed)
  // Chat suggests at most three shortcuts. A plan can include all four checks.
  if (actions.length === 3) {
    for (const action of actions) allowed.delete(action)
    actions.push(...suggestedChatActions(request, allowed))
  }
  return actions.flatMap((action): PlanKind[] => {
    if (action === "checks") return ["integrity"]
    if (action === "scenarios" || action === "review" || action === "attack") return [action]
    return []
  })
}
