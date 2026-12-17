// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Pin, Star } from "lucide-react"
import { Button } from "@/components/ui/button"

export function ContractShortcutForm({ action, selected, title, type }: {
  action: (previous: string | null) => Promise<string | null>
  selected: boolean
  title: string
  type: "pin" | "favourite"
}) {
  const [message, submit, pending] = useActionState(action, null)

  const Icon = type === "pin" ? Pin : Star
  const label = type === "pin" ? "Pin" : "Favourite"
  const help = type === "pin"
    ? selected ? "Remove shared pin" : "Pin for this project"
    : selected ? "Remove from favourites" : "Add to favourites"

  return <form className="project-contract-shortcut" action={submit}>
    <Button size="icon" variant="ghost" type="submit" disabled={pending}
      aria-label={`${label} ${title}`} aria-pressed={selected} title={help}>
      <Icon aria-hidden="true" fill={selected ? "currentColor" : "none"} />
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
