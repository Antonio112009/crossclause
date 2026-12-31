// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ArrowUpRight, CheckCircle2, ListStart } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"

export function BackgroundStart({ disabled, start }: { disabled: boolean; start: () => void }) {
  const t = useTranslations("reviewPlan")
  return <Button size="sm" type="button" variant="outline" data-background-start=""
    disabled={disabled} onClick={start}>
    <ListStart data-icon="inline-start" />{t("backgroundStart")}
  </Button>
}

export function BackgroundReceipt({ organisation, id, close }: { organisation: string; id: string; close: () => void }) {
  const t = useTranslations("reviewPlan")
  return <>
    <div className="plan-body" role="status">
      <div className="plan-history">
        <div className="plan-line"><CheckCircle2 aria-hidden="true" size={18} /><strong>{t("backgroundQueued")}</strong></div>
        <p>{t("backgroundSent")}</p>
      </div>
    </div>
    <footer>
      <div className="plan-actions">
        <Button size="sm" type="button" variant="ghost" onClick={close}>{t("close")}</Button>
        <a className={buttonVariants({ size: "sm" })} data-background-link="" target="_blank" rel="noopener noreferrer"
          href={`/workspace/${organisation}/tasks?job=${id}`}>
          {t("backgroundOpen")}<ArrowUpRight data-icon="inline-end" aria-hidden="true" />
        </a>
      </div>
    </footer>
  </>
}
