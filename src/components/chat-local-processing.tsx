// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ChevronDown, Server } from "lucide-react"
import { useTranslations } from "next-intl"

export function ChatLocalProcessing({ body, text, label, help }: {
  body: string; text: string; label?: string; help: string
}) {
  const t = useTranslations("documentChat")
  const encoder = new TextEncoder()
  return <details className="document-chat-processing">
    <summary>
      <Server className="size-4" aria-hidden="true" />
      {t("localProcessing")}
      <ChevronDown className="size-3.5" aria-hidden="true" />
    </summary>
    <div>
      <p className="font-medium">{window.location.origin}</p>
      <dl>
        <dt>{label ?? t("questionSize")}</dt>
        <dd data-bytes="message">{t("bytes", { count: encoder.encode(text).byteLength })}</dd>
        <dt>{t("requestSize")}</dt>
        <dd data-bytes="request">{t("bytes", { count: encoder.encode(body).byteLength })}</dd>
        <dt>{t("externalProviders")}</dt>
        <dd data-bytes="external">{t("bytes", { count: 0 })}</dd>
      </dl>
      <p>{help}</p>
    </div>
  </details>
}
