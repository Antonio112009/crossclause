// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { PasswordInput } from "@/components/password-input"
import { Button } from "@/components/ui/button"
import { redeemInvitation } from "./actions"

export function AcceptInvitationForm({ signedInEmail, factorRequired }: { signedInEmail?: string; factorRequired: boolean }) {
  const [token, setToken] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [error, submit, pending] = useActionState(redeemInvitation, null)
  const router = useRouter()

  useEffect(() => {
    function readLink() {
      setToken(window.location.hash.slice(1))
    }
    readLink()
    window.addEventListener("hashchange", readLink)
    return () => window.removeEventListener("hashchange", readLink)
  }, [])

  useEffect(() => {
    if (signedInEmail && !factorRequired) return
    const onFocus = () => router.refresh()
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [router, signedInEmail, factorRequired])

  if (token === null) return <p role="status">Opening invitation…</p>
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return <p>Open the full invitation link shared by the project owner.</p>
  if (factorRequired) return <p><a className="invitation-action" href="/sign-in" target="_blank" rel="noreferrer">Finish signing in</a> in the new tab, then return here.</p>

  return <>
    {signedInEmail ? <p>Accept as <strong>{signedInEmail}</strong>.</p>
      : <p>Have an account? <a className="invitation-action" href="/sign-in" target="_blank" rel="noreferrer">Sign in</a> in the new tab, then return here.</p>}
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <input type="hidden" name="token" value={token} />
        {!signedInEmail && <>
          <label className="identity-input">Invited email address
            <input name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          <label className="identity-input">Name
            <input name="name" autoComplete="name" required maxLength={160} value={name} onChange={event => setName(event.target.value)} />
          </label>
          <PasswordInput label="New password" creating />
        </>}
        <Button type="submit">{pending ? "Accepting…" : signedInEmail ? "Accept invitation" : "Create account and accept"}</Button>
      </fieldset>
      {error && <p className="identity-error" role="alert">{error}</p>}
    </form>
  </>
}
