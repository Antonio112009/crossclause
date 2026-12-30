// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"
import { ArrowRight, LockKeyhole } from "lucide-react"
import { Button } from "@/components/ui/button"
import { roleLimit, validAttackRoles } from "@/lib/contract-attack"
import { depthFor, modelFor, type ModelChatOptions } from "@/lib/model-chat"
import { sides, type Side, type SimulationRole, type SimulationSetup } from "@/lib/simulation"

const roles = [...sides, "arbiter"] as const
const destination = (id: string) => id.startsWith("compatible-") ? id : "openai"

export function SimulationSetupForm({ options, revision, saved, clause, initial, busy, start }: {
  options: ModelChatOptions
  revision: number
  saved: boolean
  clause?: { id: string; label: string }
  initial?: Partial<SimulationSetup>
  busy: boolean
  start: (setup: SimulationSetup) => void
}) {
  const t = useTranslations("simulation")
  const attack = useTranslations("contractAttack")
  const model = useTranslations("modelChat")
  const preset = modelFor("review", options.routes)
  const depth = depthFor("review", options.routes)
  const models = options.models.filter(item => (item.id === preset || options.routes?.choices?.includes(item.id)) &&
    (depth === "auto" || item.reasoning))
  const [setup, setSetup] = useState<SimulationSetup>(() => ({
    claimant: attack("client"), respondent: attack("supplier"), issue: "", facts: "", assumptions: "", evidence: "",
    rounds: 2, routes: { claimant: preset, respondent: preset, arbiter: preset }, ...initial,
  }))
  const { routes, human } = setup
  const validNames = validAttackRoles(setup.claimant, setup.respondent)
  const validRoutes = roles.every(role => models.some(item => item.id === routes[role])) &&
    roles.every(role => role === human || destination(routes[role]) === destination(routes.arbiter))
  const moved = setup.focus && setup.focus !== clause?.id
  const ready = saved && validNames && validRoutes && !moved && setup.issue.trim() !== ""

  function choose(role: SimulationRole, id: string) {
    // The OpenAI routes share a destination. A compatible route identifies its own connection.
    const next = { ...routes, [role]: id }
    for (const name of roles) if (destination(next[name]) !== destination(id)) next[name] = id
    setSetup({ ...setup, routes: next })
  }

  return <form className="simulation-form" onSubmit={event => {
    event.preventDefault()
    if (busy || !ready) return
    start({
      ...setup, claimant: setup.claimant.trim(), respondent: setup.respondent.trim(), issue: setup.issue.trim(),
      facts: setup.facts.trim(), assumptions: setup.assumptions.trim(), evidence: setup.evidence.trim(),
    })
  }}>
    <div className="simulation-heading">
      <div><h3>{t("new")}</h3><p>{t("setupHelp")}</p></div>
      <span className="simulation-revision"><LockKeyhole aria-hidden="true" />{model("revision", { revision })}</span>
    </div>
    <fieldset disabled={busy} className="simulation-pair">
      <legend className="sr-only">{t("parties")}</legend>
      {sides.map(side => <label key={side}>{t(side)}
        <input autoComplete="off" required maxLength={roleLimit} value={setup[side]} aria-invalid={!validNames}
          onChange={event => setSetup({ ...setup, [side]: event.target.value })} />
      </label>)}
      {!validNames && <p role="alert" className="col-span-full">{attack("roleError", { count: roleLimit })}</p>}
      {(["issue", "facts", "assumptions", "evidence"] as const).map(item => <label key={item}>{t(item)}
        <textarea required={item === "issue"} value={setup[item]} rows={3} maxLength={1500} placeholder={t(`${item}Help`)}
          onChange={event => setSetup({ ...setup, [item]: event.target.value })} />
      </label>)}
      <div className="col-span-full">
        <label className="simulation-focus">
          <input type="checkbox" checked={Boolean(setup.focus)} className="size-4 shrink-0 accent-primary"
            disabled={!clause && !setup.focus} onChange={event => setSetup({ ...setup, focus: event.target.checked ? clause?.id : undefined })} />
          {attack("focus")}
        </label>
        <p className="simulation-note">{moved ? attack("focusChanged") : setup.focus ? clause?.label : t("focusHelp")}</p>
      </div>
    </fieldset>
    <fieldset disabled={busy} className="simulation-pair">
      <legend className="sr-only">{t("format")}</legend>
      <label>{t("rounds")}
        <select value={setup.rounds} onChange={event => setSetup({ ...setup, rounds: Number(event.target.value) })}>
          {[2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>{t("humanRole")}
        <select value={human ?? ""} onChange={event => setSetup({ ...setup, human: event.target.value as Side || undefined })}>
          <option value="">{t("observer")}</option>
          {sides.map(side => <option key={side} value={side}>{t(side)} · {setup[side]}</option>)}
        </select>
      </label>
    </fieldset>
    <fieldset disabled={busy} className="simulation-models">
      <legend>{t("models")}</legend>
      <p className="simulation-note">{t("modelsHelp")} {model("depth")} · {model(depth)}</p>
      <div className="simulation-columns">
        {roles.map(role => <label key={role}>{t(`${role}Model`)}
          {human === role ? <span className="simulation-human">{t("humanFree")}</span>
            : <select value={routes[role]} onChange={event => choose(role, event.target.value)}>
              {!models.some(item => item.id === routes[role]) && <option value={routes[role]} disabled>{model("missingModel")}</option>}
              {models.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
            </select>}
        </label>)}
      </div>
      {!validRoutes && <p role="alert">{t("routesInvalid")}</p>}
    </fieldset>
    <div className="simulation-actions">
      <p className="simulation-note">{saved ? t("startHelp") : t("saveFirst")}</p>
      <Button type="submit" disabled={busy || !ready}>{t("start")}<ArrowRight data-icon="inline-end" aria-hidden="true" /></Button>
    </div>
  </form>
}
