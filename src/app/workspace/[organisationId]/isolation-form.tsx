// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function IsolationForm({ action, isolated }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  isolated: boolean
}) {
  const [message, submit, pending] = useActionState(action, null)

  return <form className="isolation-form" action={submit}>
    <label className="clause-link-wording">
      <input type="checkbox" name="isolated" defaultChecked={isolated} />
      Keep this organisation isolated
    </label>
    <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save isolation setting"}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
