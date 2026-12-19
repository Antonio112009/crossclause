// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { buttonVariants } from "@/components/ui/button"
import { integrityScheduleLimit } from "@/lib/draft-integrity"
import type { LinkedScheduleSnapshot } from "@/server/snapshot-schedules"

export function IntegrityRunForm({ action, operation, schedules }: {
  action: (previous: string | null, form: FormData) => Promise<string | null>
  operation: "queue" | "cancel" | "retry" | "retry-schedules"
  schedules?: (LinkedScheduleSnapshot & { linkId: string })[]
}) {
  const [message, submit, pending] = useActionState(action, null)
  const queue = operation === "queue"
  const labels = {
    queue: "Queue selected checks", cancel: "Cancel run", retry: "Retry failed run", "retry-schedules": "Retry failed schedule checks",
  }
  return <form action={submit} className={queue ? "space-y-3" : undefined}>
    {queue && <fieldset className="space-y-2" disabled={pending}>
      <legend className="sr-only">Checks to run</legend>
      <label className="flex items-center gap-2"><input type="checkbox" name="clauses" defaultChecked />
        Empty clauses, unresolved references, unfilled fields and repeated numbers</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="starter" defaultChecked />
        Missing starter sections</label>
    </fieldset>}
    {queue && schedules?.length ? <fieldset className="space-y-2" disabled={pending}>
      <legend>Linked schedules</legend>
      <p className="projects-empty">Select up to {integrityScheduleLimit} schedules to check for empty clauses, unresolved references and unfilled drafting fields.</p>
      {schedules.map(schedule => <label key={schedule.linkId} className="flex items-center gap-2">
        <input type="checkbox" name="schedule" value={schedule.linkId} />
        {schedule.title} · {schedule.name} · Revision {schedule.revision}
      </label>)}
    </fieldset> : null}
    <button type="submit" className={buttonVariants({ variant: "outline" })} disabled={pending}>
      {labels[operation]}
    </button>
    {message && <p role="status">{message}</p>}
  </form>
}
