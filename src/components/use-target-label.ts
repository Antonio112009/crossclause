// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { clauseNumber, type ClauseNumbering } from "@/lib/clause-hierarchy"
import { isClauseId, targetClause, type Target } from "@/lib/contract"

export function useTargetLabel() {
  const t = useTranslations("contractEditor")
  return (target: Target, numbering: ClauseNumbering) => {
    const number = clauseNumber(targetClause(target), numbering)
    if (number === undefined) return t("unresolved")
    return isClauseId(target) ? t("clause", { number }) : t("definedTerm")
  }
}
