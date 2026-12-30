// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { aiFields, aiProviders, aiPurposes, type AiPolicy } from "@/lib/ai-policy"

type Action = (previous: string | null, form: FormData) => Promise<string | null>

export function RevokeForm({ action }: { action: Action }) {
  const t = useTranslations("aiPermissions")
  const [error, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button type="submit" variant="outline" size="lg" disabled={pending}>{t(pending ? "saving" : "revoke")}</Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}

function Choice({ name, value, label, initial, required }: {
  name: "projectIds" | "purposes" | "fields"
  value: string
  label: string
  initial: boolean
  required?: boolean
}) {
  const [checked, setChecked] = useState(initial)
  return <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-muted">
    <input className="size-4 shrink-0 accent-primary" type="checkbox" name={name} value={value}
      required={required} checked={checked} onChange={event => setChecked(event.target.checked)} />
    <span className="wrap-anywhere">{label}</span>
  </label>
}

function Limit({ name, initial, min, max }: {
  name: "maxBytes" | "retentionDays" | "monthlyPounds" | "runPounds"
  initial: string
  min?: number
  max?: number
}) {
  const t = useTranslations("aiPermissions")
  const [value, setValue] = useState(initial)
  return <label className="identity-input">
    {t(name)}
    <input name={name} type={max === undefined ? "text" : "number"} min={min} max={max} required
      inputMode={max === undefined ? "decimal" : "numeric"} value={value} onChange={event => setValue(event.target.value)} />
  </label>
}

export function PermissionsForm({ action, policy, projects }: {
  action: Action
  policy: AiPolicy
  projects: { id: string; name: string }[]
}) {
  const t = useTranslations("aiPermissions")
  const format = useFormatter()
  const price = (pence: number) => format.number(pence / 100, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const [error, submit, pending] = useActionState(action, null)
  const [provider, setProvider] = useState<string>(policy.enabled ? policy.provider : "openai")
  const missing = policy.projectIds.some(id => !projects.some(project => project.id === id))
  return <form className="my-4 rounded-xl border border-border bg-background p-5" action={submit}>
    <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5">
      <legend className="mb-3 text-lg font-semibold">{t(policy.enabled ? "edit" : "grant")}</legend>
      <label className="identity-input">
        {t("provider")}
        <select name="provider" value={provider} onChange={event => setProvider(event.target.value)}>
          <option value="openai">{t("providers.openai")}</option>
          {aiProviders.filter(value => value !== "openai").map(value =>
            <option key={value} value={value}>{t(`providers.${value}`)}</option>)}
        </select>
      </label>
      <p className="text-sm text-[color:var(--soft)]">{t(provider === "openai" ? "openAiHint" : "otherHint")}</p>
      <div className="flex flex-col gap-5 sm:flex-row">
        <fieldset className="min-w-0 flex-1">
          <legend className="mb-1 font-semibold">{t("projects")}</legend>
          {!projects.length && <p>{t("noProjects")}</p>}
          <div className="max-h-52 overflow-y-auto p-1">
            {projects.map(project => <Choice key={project.id} name="projectIds" value={project.id} label={project.name}
              initial={policy.projectIds.includes(project.id)} />)}
          </div>
          {missing && <p className="text-[color:var(--soft)]">{t("missingProjects")}</p>}
        </fieldset>
        <fieldset className="min-w-0 flex-1">
          <legend className="mb-1 font-semibold">{t("tasks")}</legend>
          {aiPurposes.map(value => <Choice key={value} name="purposes" value={value} label={t(`purposes.${value}`)}
            initial={policy.purposes.includes(value)} />)}
          {provider === "openai" && <p className="mt-1 text-sm text-[color:var(--soft)]">{t("routing")}</p>}
        </fieldset>
      </div>
      <fieldset>
        <legend className="font-semibold">{t("data")}</legend>
        <div className="flex flex-wrap gap-x-3">
          {aiFields.map(value => <Choice key={value} name="fields" value={value} label={t(`fields.${value}`)}
            initial={value === "question" || policy.fields.includes(value)} required={value === "question"} />)}
        </div>
        <p className="text-sm text-[color:var(--soft)]">{t("excluded")}</p>
      </fieldset>
      <fieldset>
        <legend className="mb-3 font-semibold">{t("limits")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Limit name="maxBytes" initial={String(policy.maxBytes)} min={1} max={1048576} />
          <Limit name="retentionDays" initial={String(policy.retentionDays)} min={0} max={365} />
          <Limit name="monthlyPounds" initial={price(policy.monthlyPence)} />
          <Limit name="runPounds" initial={price(policy.runPence)} />
        </div>
        <p className="mt-2 text-sm text-[color:var(--soft)]">{t("budgetHint")}</p>
      </fieldset>
      {error && <p className="identity-error" role="alert">{error}</p>}
      <Button className="self-start" size="lg" type="submit" disabled={pending || !projects.length}>{t(pending ? "saving" : "save")}</Button>
    </fieldset>
  </form>
}
