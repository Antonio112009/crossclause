// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useEffect, useState, type FormEvent } from "react"
import { authRetrySeconds } from "@/lib/auth-retry"
import { signInLocation } from "@/lib/contract-links"
import { PasswordInput } from "@/components/password-input"
import { Button } from "@/components/ui/button"

class AuthenticationRateLimit extends Error {
  readonly seconds: number

  constructor(retryAfter: string | null) {
    super("Too many attempts. Wait a minute and try again.")
    this.seconds = authRetrySeconds(retryAfter)
  }
}

async function postAuth(path: string, values: Record<string, string>) {
  const response = await fetch("/api/auth/" + path, {
    method: "POST", cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(values),
  })
  if (!response.ok) {
    if (response.status === 429) throw new AuthenticationRateLimit(response.headers.get("retry-after"))
    if (response.status === 503) throw Error("The sign-in service is temporarily unavailable.")
    return null
  }
  return response.json()
}

function errorMessage(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "The sign-in service could not be reached. Try again."
}

function useAuthenticationCooldown(action: string) {
  const [deadlines, setDeadlines] = useState<Record<string, number>>({})
  const [observedAt, setObservedAt] = useState(0)
  const deadline = deadlines[action] ?? 0

  useEffect(() => {
    if (!deadline) return
    let timer: ReturnType<typeof setTimeout>
    function update() {
      const now = Date.now()
      setObservedAt(now)
      if (now < deadline) timer = setTimeout(update, Math.min(1000, deadline - now))
    }
    update()
    return () => clearTimeout(timer)
  }, [deadline])

  function handleError(failure: unknown) {
    if (!(failure instanceof AuthenticationRateLimit)) return errorMessage(failure)
    const now = Date.now()
    setObservedAt(now)
    setDeadlines(current => ({ ...current, [action]: now + failure.seconds * 1000 }))
    return ""
  }

  return { seconds: Math.max(0, Math.ceil((deadline - observedAt) / 1000)), handleError }
}

function AuthenticationRetryNotice({ seconds }: { seconds: number }) {
  const t = useTranslations("authentication")
  return seconds > 0 && <p className="identity-error">
    <span role="alert">{t("tooManyAttempts")}</span>{" "}
    <span>{t("retryIn", { seconds })}</span>
  </p>
}

function AuthInput({ name, label, type, autoComplete, code = false, maxLength }: {
  name: string
  label: string
  type?: string
  autoComplete?: string
  code?: boolean
  maxLength?: number
}) {
  return <label className="identity-input">
    <span>{label}</span>
    <input name={name} type={type ?? "text"} required autoComplete={autoComplete} maxLength={code ? 6 : maxLength}
      inputMode={code ? "numeric" : undefined} pattern={code ? "[0-9]{6}" : undefined} />
  </label>
}

export function SignInForm({ destination = "/workspace" }: { destination?: string }) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [step, setStep] = useState<"password" | "totp" | "recovery">("password")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const factorAction = step === "totp" ? "two-factor/verify-totp" : "two-factor/verify-backup-code"
  const action = step === "password" ? "sign-in/email" : factorAction
  const cooldown = useAuthenticationCooldown(action)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || cooldown.seconds > 0) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      if (step === "password") {
        const result = await postAuth(action, {
          email: String(fields.get("email") ?? "").trim(),
          password: String(fields.get("password") ?? ""),
        })
        if (!result) setError("Sign-in failed. Check your email and password.")
        else if (result.twoFactorRedirect === true) setStep("totp")
        else window.location.replace(signInLocation("sign-in/second-factor", destination === "/workspace" ? undefined : destination))
      } else {
        const result = await postAuth(action, { code: String(fields.get("code") ?? "").trim() })
        if (result) window.location.replace(destination)
        else setError("That code could not be verified. Try again.")
      }
    } catch (failure) {
      setError(cooldown.handleError(failure))
    } finally {
      setBusy(false)
    }
  }

  return <section className="identity-card">
    <h1>{step === "password" ? "Sign in" : "Verify your sign-in"}</h1>
    {step !== "password" && <p>{step === "totp" ? "Enter the code from your authenticator app." : "Enter an unused recovery code."}</p>}
    <form className="identity-form" method="post" onSubmit={submit} key={step}>
      <fieldset disabled={busy || !ready}>
        {step === "password" ? <>
          <AuthInput name="email" label="Email" type="email" autoComplete="username" maxLength={254} />
          <PasswordInput label="Password" />
        </> : <AuthInput name="code" label={step === "totp" ? "Authenticator code" : "Recovery code"}
          autoComplete="one-time-code" code={step === "totp"} maxLength={64} />}
        {error && <p className="identity-error" role="alert">{error}</p>}
        <AuthenticationRetryNotice seconds={cooldown.seconds} />
        <Button type="submit" disabled={cooldown.seconds > 0}>{busy ? "Verifying…" : step === "password" ? "Sign in" : "Verify"}</Button>
      </fieldset>
    </form>
    {step !== "password" && <div className="flex flex-wrap gap-x-4">
      <button className="identity-text-button" type="button" disabled={busy}
        onClick={() => { setError(""); setStep(step === "totp" ? "recovery" : "totp") }}>
        {step === "totp" ? "Use a recovery code" : "Use an authenticator code"}
      </button>
      <button className="identity-text-button" type="button" disabled={busy}
        onClick={() => { setError(""); setStep("password") }}>Back to sign in</button>
    </div>}
  </section>
}

export function SetupSecondFactor({ destination }: { destination?: string }) {
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const [setup, setSetup] = useState<{ key: string; recovery: string[] }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const action = setup ? "two-factor/verify-totp" : "two-factor/enable"
  const cooldown = useAuthenticationCooldown(action)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || cooldown.seconds > 0) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      if (!setup) {
        const result = await postAuth(action, { password: String(fields.get("password") ?? "") })
        if (!result) {
          setError("Could not start setup. Check your password.")
          return
        }
        const uri = URL.canParse(result.totpURI) ? new URL(result.totpURI) : null
        const key = uri?.protocol === "otpauth:" && uri.hostname === "totp" ? uri.searchParams.get("secret") : null
        if (!key || !Array.isArray(result.backupCodes) || !result.backupCodes.every((code: unknown) => typeof code === "string")) {
          setError("Could not read the setup information. Try again.")
          return
        }
        setSetup({ key, recovery: result.backupCodes })
      } else {
        const result = await postAuth(action, { code: String(fields.get("code") ?? "").trim() })
        if (result) window.location.replace(destination ?? "/workspace")
        else setError("That code could not be verified. Check your authenticator and try again.")
      }
    } catch (failure) {
      setError(cooldown.handleError(failure))
    } finally {
      setBusy(false)
    }
  }

  return <section className="identity-card">
    <h1>Set up two-factor authentication</h1>
    {!setup ? <p>Confirm your password to set up an authenticator app.</p> : <div className="identity-enrolment">
      <div>
        <h2>Setup key</h2>
        <p>Add this key to your authenticator app under Crossclause.</p>
        <code data-testid="authenticator-key">{setup.key}</code>
      </div>
      <div>
        <h2>Recovery codes</h2>
        <p>Save these somewhere secure before continuing. Each code works once.</p>
        <ul>{setup.recovery.map(code => <li key={code}><code>{code}</code></li>)}</ul>
      </div>
    </div>}
    <form className="identity-form" method="post" onSubmit={submit} key={setup ? "setup" : "password"}>
      <fieldset disabled={busy || !ready}>
        {setup ? <AuthInput name="code" label="Authenticator code" code autoComplete="one-time-code" /> :
          <PasswordInput label="Password" />}
        {error && <p className="identity-error" role="alert">{error}</p>}
        <AuthenticationRetryNotice seconds={cooldown.seconds} />
        <Button type="submit" disabled={cooldown.seconds > 0}>{busy ? "Verifying…" : setup ? "Confirm and continue" : "Continue"}</Button>
      </fieldset>
    </form>
    <div className="mt-4"><SignOutButton destination={signInLocation("sign-in", destination)} label="Cancel setup" /></div>
  </section>
}

export function SignOutButton({ destination = "/sign-in", label = "Sign out", failureLabel }: {
  destination?: string; label?: string; failureLabel?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function signOut() {
    setBusy(true)
    setError("")
    try {
      if (await postAuth("sign-out", {})) window.location.replace(destination)
      else setError(failureLabel ?? "Could not sign out. Try again.")
    } catch (failure) {
      setError(failureLabel ?? errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return <div className="identity-signout">
    {error && <p role="alert" className="identity-error">{error}</p>}
    <Button variant="outline" type="button" disabled={busy} onClick={signOut}>{label}</Button>
  </div>
}
