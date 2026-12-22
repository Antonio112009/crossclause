// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"
import { buttonVariants } from "@/components/ui/button"
import { integrityScheduleLimit } from "@/lib/draft-integrity"
import type { LinkedScheduleSnapshot } from "@/server/snapshot-schedules"

export function IntegrityRunForm({ action, operation, schedules }: {
  action: (previous: string | null, form: FormData) => Promise<string | null>
  operation: "queue" | "cancel" | "retry" | "retry-schedules"
  schedules?: (LinkedScheduleSnapshot & { linkId: string })[]
}) {
  const t = useTranslations("integrityRuns.form")
  const [message, submit, pending] = useActionState(action, null)
  const queue = operation === "queue"
  return <form action={submit} className={queue ? "space-y-3" : undefined}>
    {queue && <fieldset className="space-y-2" disabled={pending}>
      <legend className="sr-only">{t("checks")}</legend>
      <label className="flex items-center gap-2"><input type="checkbox" name="clauses" defaultChecked />
        {t("clauses")}</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="starter" defaultChecked />
        {t("starter")}</label>
    </fieldset>}
    {queue && schedules?.length ? <fieldset className="space-y-2" disabled={pending}>
      <legend>{t("schedules")}</legend>
      <p className="projects-empty">{t("schedulesHelp", { limit: integrityScheduleLimit })}</p>
      {schedules.map(schedule => <label key={schedule.linkId} className="flex items-center gap-2">
        <input type="checkbox" name="schedule" value={schedule.linkId} />
        {schedule.title} · {schedule.name} · {t("revision", { revision: schedule.revision })}
      </label>)}
    </fieldset> : null}
    <button type="submit" className={buttonVariants({ variant: "outline" })} disabled={pending}>
      {t(`operations.${operation}`)}
    </button>
    {message && <p role="status">{message}</p>}
  </form>
}
