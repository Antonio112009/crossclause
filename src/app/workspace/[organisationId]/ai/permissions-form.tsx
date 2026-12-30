// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { aiFields, aiProviders, aiPurposes, defaultAiRoutes, type AiPolicy, type AiPurpose, type AiRoutes } from "@/lib/ai-policy"
import { depthFor, modelFor, reasoningDepths, type ModelChoice } from "@/lib/model-chat"

type Action = (previous: string | null, form: FormData) => Promise<string | null>
function modelName(model: ModelChoice) {
  if (model.id === "gpt-6.2-sol") return "GPT-6.2 Sol"
  if (model.id === "gpt-6.3-astra") return "GPT-6.3 Astra"
  return model.provider + " · " + model.model
}

function ModelChoices({ models, selected, change }: {
  models: ModelChoice[]
  selected: string[]
  change: (choices: string[]) => void
}) {
  const t = useTranslations("aiPermissions")
  const format = useFormatter()
  const price = (cents: number) => format.number(cents / 100, { style: "currency", currency: "USD" })
  return <fieldset className="min-w-0">
    <legend className="mb-1 font-semibold">{t("choices")}</legend>
    <p className="mb-2 text-sm text-[color:var(--soft)]">{t("choiceHint")}</p>
    {selected.some(id => !models.some(model => model.id === id)) &&
      <p role="alert" className="identity-error">{t("changedCatalogue")}</p>}
    <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
      {models.map(model => <li key={model.id}>
        <label className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted">
          <input name="choices" type="checkbox" className="mt-1 size-4 shrink-0 accent-primary"
            value={model.id} checked={selected.includes(model.id)} aria-labelledby={`name-${model.id}`} aria-describedby={`terms-${model.id}`}
            onChange={event => change(event.target.checked ? [...selected, model.id] : selected.filter(id => id !== model.id))} />
          <span className="min-w-0 flex-1 wrap-anywhere">
            <strong id={`name-${model.id}`}>{modelName(model)}</strong>
            <span id={`terms-${model.id}`} className="block text-sm text-[color:var(--soft)]">
              <span className="block">{model.origin} · {t("retention", { days: model.retentionDays })} · {t(model.reasoning ? "adjustable" : "autoOnly")}</span>
              {t("prices", { input: price(model.inputCents), output: price(model.outputCents) })}
            </span>
          </span>
        </label>
      </li>)}
    </ul>
  </fieldset>
}

export function RevokeForm({ action }: { action: Action }) {
  const t = useTranslations("aiPermissions")
  const [error, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button type="submit" variant="outline" size="lg" disabled={pending}>{t(pending ? "saving" : "revoke")}</Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}

function Choice({ name, value, label, initial, required, describedBy }: {
  name: "projectIds" | "purposes" | "fields"
  value: string
  label: string
  initial: boolean
  required?: boolean
  describedBy?: string
}) {
  const [checked, setChecked] = useState(initial)
  return <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-muted">
    <input className="size-4 shrink-0 accent-primary" type="checkbox" name={name} value={value}
      aria-describedby={describedBy} required={required} checked={checked} onChange={event => setChecked(event.target.checked)} />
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

export function PermissionsForm({ action, policy, projects, catalogue }: {
  action: Action
  policy: AiPolicy
  projects: { id: string; name: string }[]
  catalogue: ModelChoice[]
}) {
  const t = useTranslations("aiPermissions")
  const format = useFormatter()
  const price = (pence: number) => format.number(pence / 100, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const [error, submit, pending] = useActionState(action, null)
  const [provider, setProvider] = useState<string>(policy.enabled ? policy.provider : "openai")
  const openAi = useState(policy.provider === "openai" && policy.routes || defaultAiRoutes)
  const compatible = useState<AiRoutes>(policy.provider === "compatible" && policy.routes || { defaultModel: "", overrides: {} })
  const [routes, setRoutes] = provider === "compatible" ? compatible : openAi
  const models = provider === "openai" ? catalogue : provider === "compatible" ? catalogue.filter(model => model.id.startsWith("compatible-")) : []
  const choices = routes.choices ?? []
  const current = models.find(model => model.id === routes.defaultModel)
  const defaultDepth = routes.defaultDepth ?? "auto"
  function selectors(task?: AiPurpose) {
    const id = task ? modelFor(task, routes) : routes.defaultModel
    const effective = models.find(model => model.id === id)
    const unapproved = id.startsWith("compatible-") && !choices.includes(id)
    const invalidDepth = effective?.reasoning === false && (task ? depthFor(task, routes) : defaultDepth) !== "auto"
    const selected = task ? routes.overrides[task] ?? "inherit" : routes.defaultModel
    return <>
      <label className="identity-input min-w-0 flex-[1_1_16rem]">
        {task ? <span className="sr-only">{t(`purposes.${task}`)}</span> : t("defaultModel")}
        <select name={task ? "model." + task : "defaultModel"} value={selected} required
          aria-invalid={unapproved || (!!id && !effective)}
          onChange={event => {
            const value = event.target.value
            if (!task) return setRoutes({ ...routes, defaultModel: value })
            const overrides = { ...routes.overrides }
            if (value === "inherit") delete overrides[task]
            else overrides[task] = value
            setRoutes({ ...routes, overrides })
          }}>
          {task && <option value="inherit">{current ? t("inherit", { model: modelName(current) }) : t("inheritMissing")}</option>}
          {!effective && selected !== "inherit" && <option value={selected} disabled>{t(id ? "unavailableModel" : "chooseModel")}</option>}
          {models.map(model => <option key={model.id} value={model.id}>{modelName(model)}</option>)}
        </select>
        {unapproved && effective && <span className="text-destructive">{t("approveModel")}</span>}
      </label>
      <label className="identity-input min-w-0 flex-[1_1_13rem]">
        {task ? <span className="sr-only">{t("taskDepth", { task: t(`purposes.${task}`) })}</span> : t("defaultDepth")}
        <select name={task ? "depth." + task : "defaultDepth"} value={task ? routes.depths?.[task] ?? "inherit" : defaultDepth}
          aria-invalid={invalidDepth}
          onChange={event => {
            const value = reasoningDepths.find(depth => depth === event.target.value)
            if (!task) return setRoutes({ ...routes, defaultDepth: value })
            const depths = { ...routes.depths }
            if (value) depths[task] = value
            else delete depths[task]
            setRoutes({ ...routes, depths })
          }}>
          {task && <option value="inherit">{t("inherit", { model: t(`depths.${defaultDepth}`) })}</option>}
          {reasoningDepths.map(depth => <option key={depth} value={depth} disabled={depth !== "auto" && effective?.reasoning === false}>
            {t(`depths.${depth}`)}
          </option>)}
        </select>
        {invalidDepth && <span className="text-destructive">{t("autoOnly")}</span>}
      </label>
    </>
  }
  const missing = policy.projectIds.some(id => !projects.some(project => project.id === id))
  return <form className="my-4 rounded-xl border border-border bg-background p-5" action={submit}>
    <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5">
      <legend className="mb-3 text-lg font-semibold">{t(policy.enabled ? "edit" : "grant")}</legend>
      <div className="flex flex-wrap items-end gap-4">
        <label className="identity-input min-w-0 flex-[1_1_16rem]">
          {t("provider")}
          <select name="provider" value={provider} onChange={event => setProvider(event.target.value)}>
            <option value="openai">{t("providers.openai")}</option>
            {aiProviders.filter(value => value !== "openai").map(value =>
              <option key={value} value={value}>{t(`providers.${value}`)}</option>)}
          </select>
        </label>
        {models.length > 0 && selectors()}
      </div>
      <p className="text-sm text-[color:var(--soft)]">{t(provider === "openai" ? "openAiHint" : models.length ? "compatibleHint" : "otherHint")}</p>
      {models.length > 0 && <ModelChoices models={models} selected={choices} change={choices => setRoutes({ ...routes, choices })} />}
      <fieldset className="min-w-0">
        <legend className="mb-1 font-semibold">{t("projects")}</legend>
        {!projects.length && <p>{t("noProjects")}</p>}
        <div className="flex max-h-52 flex-wrap gap-x-3 overflow-y-auto p-1">
          {projects.map(project => <Choice key={project.id} name="projectIds" value={project.id} label={project.name}
            initial={policy.projectIds.includes(project.id)} />)}
        </div>
        {missing && <p className="text-[color:var(--soft)]">{t("missingProjects")}</p>}
      </fieldset>
      <fieldset className="min-w-0">
        <legend className="mb-1 font-semibold">{t("tasks")}</legend>
        {models.length > 0 && <p className="mb-2 text-sm text-[color:var(--soft)]">{t("routing")}</p>}
        <div className="divide-y divide-border">
          {aiPurposes.map(task => <div key={task} className="flex min-w-0 flex-wrap items-start gap-2 py-2">
            <div className="min-w-0 flex-[1_1_13rem]">
              <Choice name="purposes" value={task} label={t(`purposes.${task}`)} initial={policy.purposes.includes(task)} />
            </div>
            {models.length > 0 && selectors(task)}
          </div>)}
        </div>
      </fieldset>
      <fieldset>
        <legend className="font-semibold">{t("data")}</legend>
        <div className="flex flex-wrap gap-x-3">
          {aiFields.map(value => <Choice key={value} name="fields" value={value} label={t(`fields.${value}`)}
            initial={value === "question" || policy.fields.includes(value)} required={value === "question"}
            describedBy={value === "history" ? "ai-history-hint" : value === "negotiation" ? "ai-negotiation-hint" :
              value === "deal" ? "ai-deal-hint" : undefined} />)}
        </div>
        <p id="ai-deal-hint" className="mb-1 text-sm text-[color:var(--soft)]">{t("dealHint")}</p>
        <p id="ai-negotiation-hint" className="mb-1 text-sm text-[color:var(--soft)]">{t("negotiationHint")}</p>
        <p id="ai-history-hint" className="mb-1 text-sm text-[color:var(--soft)]">{t("historyHint")}</p>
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
