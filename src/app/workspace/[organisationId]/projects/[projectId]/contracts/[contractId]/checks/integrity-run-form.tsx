// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { buttonVariants } from "@/components/ui/button"

export function IntegrityRunForm({ action, queue }: {
  action: (previous: string | null, form: FormData) => Promise<string | null>
  queue: boolean
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit} className={queue ? "space-y-3" : undefined}>
    {queue && <fieldset className="space-y-2" disabled={pending}>
      <legend className="sr-only">Checks to run</legend>
      <label className="flex items-center gap-2"><input type="checkbox" name="clauses" defaultChecked />
        Empty clauses and unresolved references</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="starter" defaultChecked />
        Missing starter sections</label>
    </fieldset>}
    <button type="submit" className={buttonVariants({ variant: "outline" })} disabled={pending}>
      {queue ? "Queue selected checks" : "Cancel run"}
    </button>
    {message && <p role="status">{message}</p>}
  </form>
}
