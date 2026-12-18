// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { passwordChecks, passwordMaxLength, passwordMinLength } from "@/lib/account-password"

export function PasswordInput({ label, creating = false }: { label: string; creating?: boolean }) {
  const t = useTranslations("password")
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [visible, setVisible] = useState(false)
  const [value, setValue] = useState("")
  const checks = creating ? passwordChecks(value) : null

  useEffect(() => {
    const form = field.current?.form
    const mask = () => setVisible(false)
    form?.addEventListener("submit", mask, { capture: true })
    return () => form?.removeEventListener("submit", mask, { capture: true })
  }, [])

  return <div className="identity-input">
    <label htmlFor={id}>{label}</label>
    <div className="flex items-stretch gap-2">
      <input ref={field} id={id} className="w-full" name="password" type={visible ? "text" : "password"} required
        autoComplete={creating ? "new-password" : "current-password"} maxLength={passwordMaxLength}
        minLength={creating ? passwordMinLength : undefined} spellCheck={false} autoCapitalize="none"
        value={creating ? value : undefined} onChange={creating ? event => setValue(event.target.value) : undefined}
        aria-describedby={creating ? id + "-rules" : undefined} />
      <Button type="button" variant="outline" aria-controls={id}
        aria-label={visible ? t("hidePassword") : t("showPassword")} onClick={() => setVisible(value => !value)}>
        {visible ? t("hide") : t("show")}
      </Button>
    </div>
    {checks && <ul id={id + "-rules"} className="text-sm font-normal text-muted-foreground" aria-label={t("requirements")}>
      {Object.entries(checks).map(([rule, met]) => <li key={rule}>
        {t(`rules.${rule}`, { min: passwordMinLength, max: passwordMaxLength })} · {t(met ? "met" : "required")}
      </li>)}
    </ul>}
  </div>
}
