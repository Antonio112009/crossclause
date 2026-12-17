// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Star } from "lucide-react"
import { Button } from "@/components/ui/button"

export function FavouriteContractForm({ action, favourite, title }: {
  action: (previous: string | null) => Promise<string | null>
  favourite: boolean
  title: string
}) {
  const [message, submit, pending] = useActionState(action, null)

  return <form className="project-contract-favourite" action={submit}>
    <Button size="icon" variant="ghost" type="submit" disabled={pending}
      aria-label={`Favourite ${title}`} aria-pressed={favourite} title={favourite ? "Remove from favourites" : "Add to favourites"}>
      <Star aria-hidden="true" fill={favourite ? "currentColor" : "none"} />
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
