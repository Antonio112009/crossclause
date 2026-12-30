// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Plus, Sparkles, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { criterionKeys, parseCustomScenario, validDescription, type CustomScenario, type CustomSpec,
  type GenerateScenario, type GeneratorResponse } from "@/lib/custom-scenario"
import type { CompanyExperienceProps, ExperienceCommand, ExperienceOutcome, ExperienceRule } from "@/lib/company-experience"
import { checkSuggestedWording, prepareExperience } from "@/lib/experience-rules"
import { depthFor, modelFor, reasoningDepths, type ModelChatOptions, type ReasoningDepth } from "@/lib/model-chat"

type EditorProps = Pick<CompanyExperienceProps, "revision" | "draft" | "organisationName" | "unsaved"> & {
  owner: boolean
  busy: boolean
  save: (command: Exclude<ExperienceCommand, { action: "read" }>) => void
}

export function CustomRuleText({ rule }: { rule: CustomSpec }) {
  const t = useTranslations("companyExperience.generator")
  const report = useTranslations("companyExperience")
  const { custom } = rule
  return <div className="experience-description">
    <h4>{custom.title}</h4>
    <p>{custom.event}</p>
    <p><strong>{t("risk")}</strong> · {custom.risk}</p>
    <p><strong>{t("wording")}</strong> · {custom.wording}</p>
    <p>{t("triggers")} · {custom.triggers.join(" / ")}</p>
    <ul>{custom.criteria.map(item => <li key={item.phrases.join()}>
      {item.question} <small>{item.phrases.join(" / ")}</small>
    </li>)}</ul>
    <small>{report("scope")} · {report(`scopes.${rule.scope}`)}</small>
  </div>
}

function phrases(text: string) {
  return text.split(",").map(item => item.trim())
}

export function CustomEditor({ scenario, rule, owner, organisationName, draft, revision, busy, unsaved, save }: EditorProps & {
  scenario: CustomScenario
  rule?: ExperienceRule
}) {
  const t = useTranslations("companyExperience.generator")
  const checks = useTranslations("companyExperience")
  const [value, setValue] = useState(scenario)
  const [scope, setScope] = useState(rule?.scope ?? "all")
  const [trial, setTrial] = useState<{ result: ExperienceOutcome; revision: number }>()
  const [reviewed, setReviewed] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [approved, setApproved] = useState(false)
  const request = useRef<string>(undefined)
  const reviewId = useId()
  const confirmId = useId()
  const custom = parseCustomScenario({ ...value, triggers: phrases(value.triggers.join(",")),
    criteria: value.criteria.map(item => ({ ...item, phrases: phrases(item.phrases.join(",")) })) })
  const spec: CustomSpec | undefined = custom ? {
    topic: "custom", scope, custom, safeguards: criterionKeys.slice(0, custom.criteria.length),
  } : undefined
  const result = trial?.revision === revision ? trial.result : undefined
  const ready = !!spec && reviewed && !busy

  function edit(update: Partial<CustomScenario>) {
    setTrial(undefined)
    setValue({ ...value, ...update })
    setReviewed(false)
    setConfirm(false)
    setApproved(false)
  }

  function submit(action: "activate" | "propose") {
    if (!spec || !ready || (action === "activate" && !(owner && confirm && approved))) return
    request.current ??= rule?.id ?? crypto.randomUUID()
    save({ action, id: request.current, version: rule?.version ?? 0, reviewed: true, spec })
  }

  return <div data-custom-editor="" className="experience-editor">
    <fieldset disabled={busy} spellCheck={false} className="experience-fields">
      <label>{t("title")}<input type="text" maxLength={90} value={value.title} onChange={e => edit({ title: e.target.value })} /></label>
      {(["event", "risk", "wording"] as const).map(key => <label key={key}>{t(key)}
        <textarea rows={key === "wording" ? 3 : 2} maxLength={{ event: 300, risk: 500, wording: 900 }[key]}
          value={value[key]} onChange={e => edit({ [key]: e.target.value })} />
      </label>)}
      <p>{t("phrasesHelp")}</p>
      <label>{t("triggers")}<input type="text" value={value.triggers.join(",")}
        onChange={e => edit({ triggers: e.target.value.split(",") })} /></label>
      {value.criteria.map(({ question, phrases }, index) => {
        const update = (item: CustomScenario["criteria"][number]) =>
          edit({ criteria: value.criteria.map((prior, i) => index === i ? item : prior) })
        return <fieldset key={index} className="generator-criterion">
          <legend>{t("criterion", { number: index + 1 })}</legend>
          <label>{t("question")}<input type="text" maxLength={200} value={question}
            onChange={e => update({ question: e.target.value, phrases })} /></label>
          <label>{t("phrases")}<input type="text" value={phrases.join(",")}
            onChange={e => update({ question, phrases: e.target.value.split(",") })} /></label>
          {value.criteria.length > 1 && <Button size="sm" variant="ghost" type="button"
            onClick={() => edit({ criteria: value.criteria.filter((_, i) => i !== index) })}>
            <X data-icon="inline-start" />{t("remove")}
          </Button>}
        </fieldset>
      })}
      {value.criteria.length < criterionKeys.length && <Button type="button" variant="outline"
        onClick={() => edit({ criteria: [...value.criteria, { question: "", phrases: [""] }] })}>
        <Plus data-icon="inline-start" />{t("add")}
      </Button>}
      <label>{checks("scope")}<select value={scope} onChange={e => {
        edit({})
        setScope(e.target.value === "all" ? "all" : "relevant")
      }}>
        <option value="all">{checks("scopes.all")}</option>
        <option value="relevant">{checks("scopes.relevant")}</option>
      </select></label>
      <p>{checks(`scopeHint.${scope}`)}</p>
    </fieldset>
    <div className="experience-preview">
      <h3>{checks("shared")}</h3>
      {spec ? <CustomRuleText rule={spec} /> : <p role="alert">{t("editError")}</p>}
      {spec && checkSuggestedWording(spec).status !== "matched" &&
        <p role="alert" data-wording-warning="">{t("wordingWarning")}</p>}
      <p>{checks("limits")}</p>
      <Button type="button" variant="outline" disabled={!spec || busy || unsaved}
        onClick={() => spec && setTrial({ result: prepareExperience(draft)(spec), revision })}>{t("test")}</Button>
      {result && <div role="status" data-trial-status={result.status}>
        <strong>{checks("revision", { revision })} · {checks(`statuses.${result.status}`)}</strong>
        {result.missing.map(key => <p key={key}>{value.criteria[criterionKeys.findIndex(id => id === key)]?.question}</p>)}
        {result.status === "conflict" && <p>{checks("conflictHint")}</p>}
        {!!result.clauses.length && <p>{result.clauses.map(item => checks("clause", item)).join(", ")}</p>}
      </div>}
      <label className="experience-confirm"><input type="checkbox" checked={reviewed} disabled={busy || !spec}
        aria-label={t("reviewed")} aria-describedby={reviewId} onChange={e => {
          setReviewed(e.target.checked)
          setApproved(false)
          setConfirm(false)
        }} /><span id={reviewId}>{t("share", { organisation: organisationName })}</span></label>
      {owner && confirm ? <>
        <label className="experience-confirm"><input type="checkbox" checked={approved} disabled={busy}
          aria-label={checks("confirmScope")} aria-describedby={confirmId} onChange={e => setApproved(e.target.checked)} />
          <span id={confirmId}>{checks(`confirm.${scope}`, { organisation: organisationName })}</span></label>
        <div className="experience-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setConfirm(false); setApproved(false) }}>{checks("cancel")}</Button>
          <Button type="button" disabled={!ready || !approved} onClick={() => submit("activate")}>{checks("activateNow")}</Button>
        </div>
      </> : <div className="experience-actions">
        {!rule && <Button type="button" variant={owner ? "outline" : "default"} disabled={!ready} onClick={() => submit("propose")}>
          {checks("propose")}
        </Button>}
        {owner && <Button type="button" disabled={!ready} onClick={() => setConfirm(true)}>{checks("activate")}</Button>}
      </div>}
    </div>
  </div>
}

export function ScenarioGenerator({ generate, models, ...editor }: EditorProps & {
  generate: GenerateScenario
  models: ModelChatOptions
}) {
  const t = useTranslations("companyExperience.generator")
  const preset = modelFor("review", models.routes)
  const choices = models.models.filter(model => model.id === preset || models.routes?.choices?.includes(model.id))
  const [route, setRoute] = useState(preset)
  const [depth, setDepth] = useState<ReasoningDepth>(() => depthFor("review", models.routes))
  const [description, setDescription] = useState("")
  const [result, setResult] = useState<GeneratorResponse>()
  const [pending, setPending] = useState<"preview" | "sending">()
  const [basis, setBasis] = useState(editor.revision)
  const lock = useRef(false)
  const choice = choices.find(item => item.id === route)
  const brief = description.trim()
  const valid = validDescription(brief)
  const ready = !!choice && !pending && !editor.busy && !editor.unsaved && valid
  const preview = result?.status === "preview" && editor.revision === basis ? result : undefined
  const reasoning = choice?.reasoning ? depth : "auto"

  async function request(approval?: string) {
    if (lock.current || !ready) return
    lock.current = true
    setBasis(editor.revision)
    setPending(approval ? "sending" : "preview")
    setResult(undefined)
    try {
      const response = await generate({ description: brief, revision: editor.revision, route, depth: reasoning }, approval)
      setResult(response)
      if (response.status === "generated") setDescription("")
    } catch {
      setResult({ status: approval ? "uncertain" : "unavailable" })
    } finally {
      lock.current = false
      setPending(undefined)
    }
  }

  if (result?.status === "generated") return <>
    <p role="status">{t("generated", { cost: (result.pence / 100).toFixed(2) })}</p>
    <CustomEditor {...editor} scenario={result.scenario} />
  </>

  return <div className="experience-editor">
    <fieldset className="experience-fields" disabled={!!pending}>
      <h3>{t("briefTitle")}</h3>
      <p>{t("private")}</p>
      <label>{t("description")}
        <textarea autoComplete="off" autoCorrect="off" spellCheck={false} rows={5}
          maxLength={1600} value={description} placeholder={t("example")} aria-invalid={!!brief && !valid}
          onChange={e => { setDescription(e.target.value); setResult(undefined) }} />
      </label>
      {!!brief && !valid && <p role="alert">{t("errors.invalid")}</p>}
      <label>{t("model")}<select value={route} onChange={e => { setRoute(e.target.value); setResult(undefined) }}>
        {!choice && <option value={route} disabled>{t("choose")}</option>}
        {choices.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
      </select></label>
      {choice?.reasoning && <label>{t("depth")}<select value={depth} onChange={e => {
        setDepth(e.target.value as ReasoningDepth)
        setResult(undefined)
      }}>
        {reasoningDepths.map(value => <option value={value} key={value}>{t(`levels.${value}`)}</option>)}
      </select></label>}
      <Button type="button" variant="outline" disabled={!ready} onClick={() => void request()}>{t("preview")}</Button>
    </fieldset>
    <div className="experience-preview">
      <h3>{t("outbound")}</h3>
      {pending && <p role="status">{t(pending)}</p>}
      {!pending && !result && <p>{t("before")}</p>}
      {result && result.status !== "preview" && <p role="alert">{t(`errors.${result.status}`)}</p>}
      {result?.status === "preview" && !preview && <p role="alert">{t("errors.expired")}</p>}
      {preview && <div data-generator-preview="">
        <strong>{preview.provider} · {preview.model} · {t(`levels.${preview.depth}`)}</strong>
        <p>{preview.origin}</p>
        <p>{t("terms", { bytes: preview.bytes, days: preview.retentionDays, cost: (preview.maxPence / 100).toFixed(2) })}</p>
        <details><summary>{t("instructions")}</summary><pre>{preview.instructions}</pre></details>
        <pre>{preview.input}</pre>
        <p>{t("single")}</p>
        <Button type="button" disabled={!ready} onClick={() => void request(preview.approval)}>
          <Sparkles data-icon="inline-start" />{t("confirm")}
        </Button>
      </div>}
    </div>
  </div>
}
