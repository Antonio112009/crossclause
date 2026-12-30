// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { openAiModels } from "@/lib/model-chat"
import { checkOpenAiConnection } from "./openai-actions"

export function CheckConnection({ organisationId }: { organisationId: string }) {
  const t = useTranslations("modelChat")
  const [results, check, pending] = useActionState(async () =>
    checkOpenAiConnection(organisationId).catch(() => null), undefined)
  return <form action={check} className="grid justify-items-start gap-2">
    <Button variant="outline" disabled={pending} type="submit">{t(pending ? "checking" : "check")}</Button>
    {!pending && results === null && <p role="alert">{t("unavailable")}</p>}
    {!pending && results && <ul role="status">{openAiModels.map((model, index) =>
      <li key={model}><code>{model}</code> · {t(results[index] ? "available" : "notConfirmed")}</li>)}</ul>}
  </form>
}
