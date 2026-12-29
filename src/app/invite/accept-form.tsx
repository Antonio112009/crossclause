// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useEffect, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { PasswordInput } from "@/components/password-input"
import { Button } from "@/components/ui/button"
import { redeemInvitation } from "./actions"

export function AcceptInvitationForm({ signedInEmail, factorRequired }: { signedInEmail?: string; factorRequired: boolean }) {
  const t = useTranslations("invitation")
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

  const signInLink = (text: ReactNode) => <a className="invitation-action" href="/sign-in" target="_blank" rel="noreferrer">{text}</a>

  if (token === null) return <p role="status">{t("opening")}</p>
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return <p>{t("fullLink")}</p>
  if (factorRequired) return <p>{t.rich("finishSignIn", { link: signInLink })}</p>

  return <>
    {signedInEmail ? <p>{t.rich("acceptAs", { email: signedInEmail, strong: text => <strong>{text}</strong> })}</p>
      : <p>{t.rich("haveAccount", { link: signInLink })}</p>}
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <input type="hidden" name="token" value={token} />
        {!signedInEmail && <>
          <label className="identity-input">{t("email")}
            <input name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          <label className="identity-input">{t("name")}
            <input name="name" autoComplete="name" required maxLength={160} value={name} onChange={event => setName(event.target.value)} />
          </label>
          <PasswordInput label={t("password")} creating />
        </>}
        <Button type="submit">{t(pending ? "accepting" : signedInEmail ? "accept" : "createAndAccept")}</Button>
      </fieldset>
      {error && <p className="identity-error" role="alert">{error}</p>}
    </form>
  </>
}
