// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { integrityFindingMessage } from "@/lib/draft-integrity"

export function FindingLabel({ finding }: { finding: { id: string; label: string } }) {
  const t = useTranslations("integrityFindings")
  const { kind, ...values } = integrityFindingMessage(finding)
  return t(`${kind}.label`, values)
}
