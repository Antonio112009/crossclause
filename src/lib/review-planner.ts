// SPDX-License-Identifier: AGPL-3.0-only
import { suggestedChatActions } from "./chat-intent.ts"
import { planKinds, type PlanKind } from "./chat-review-plan.ts"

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
export function suggestReviewSteps(goal: string, canReview: boolean, specialist: readonly PlanKind[] = []): PlanKind[] {
  if (broadReview(goal)) return canReview ? ["integrity", "scenarios", "review"] : ["integrity", "scenarios"]
  const request = goal.replace(/\bconsistency\b/giu, "conflicts").replace(/согласованност/giu, "противореч")
    .replace(/\bstructure\b/giu, "integrity").replace(/структур/giu, "целостност")
    .replace(/\b(?:assess|analyse|draft|prepare|review) (?:a |the )?(?:counterproposal|counteroffer|negotiation strategy)\b/giu, "check negotiations")
    .replace(/(?:юридическ\p{L}* (?:поиск|исследовани\p{L}*)|исследуй (?:законы|право))/giu, "проверь закон")
    .replace(/(?:симуляци[яию] спор(?:а|ов)|моделирование спор(?:а|ов))/giu, "смоделируй спор")
    .replace(/(?:памят[ьи] компании|факты о (?:нашей )?компании)/giu, "проверь память")
    .replace(/(?:используй|учти|подключи) (?=проверь память|проверь закон|смоделируй спор)/giu, "")
    .replace(/\b(?:use|consult|consider|apply|factor in) (?:our |the )?(?:company |business )?(?:memory|facts)\b/giu, "check memory")
    .replace(/(?:используй|учти|сверь|проверь|подключи|возьми) (?:с )?(?:нашу |нашей |наши )?(?:памятью?|факт[ыа]м?и?)\s*(?:компании|о компании)?/giu, "проверь память")
    .replace(/(?:подготовь|составь|предложи) (?:ответ клиенту|контрпредложение)/giu, "открой переговоры")
    .replace(/\b(?:prepare|draft|suggest) (?:a |the )?(?:counterproposal|counteroffer|reply to (?:the )?client)\b/giu, "check negotiations")
    .replace(/проведи исследование/giu, "проверь закон")
  const allowed = new Set(["checks", "scenarios", ...specialist])
  if (canReview) allowed.add("review").add("attack")
  const actions = suggestedChatActions(request, allowed, planKinds.length)
  return actions.flatMap((action): PlanKind[] => {
    const kind = planKinds.find(id => id === (action === "checks" ? "integrity" : action))
    return kind ? [kind] : []
  })
}
