// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowLeft, ArrowRight, Check, ChevronRight, Copy, LoaderCircle, LockKeyhole, Pencil, Plus, RotateCw, Save, Search, Trash2 } from "lucide-react"
import { playbooks } from "@/app/workspace/agent-playbooks"
import { playbookPauses, validPlaybookInput, type Playbook, type PlaybookCommand, type PlaybookData,
  type PlaybookInput, type PlaybookResult, type PlaybookRule } from "@/lib/agent-playbooks"
import type { PlanKind, PlanTarget } from "@/lib/chat-review-plan"
import { Button } from "./ui/button"
import "./agent-playbooks.css"

type Props = {
  target: PlanTarget
  actorId: string
  current: PlaybookInput
  origin?: Playbook
  available: readonly PlanKind[]
  onApply: (item: Playbook) => void
  close: () => void
}

type Failure = Exclude<PlaybookResult["status"], "ok">
type Draft = { id: string; input: PlaybookInput; title: "new" | "edit" | "replaceTitle" | "copy"; base?: Playbook }
const normalise = (text: string) => text.trim().toLowerCase().replace(/\s+/gu, " ")

// Keep version information out of the reusable fields, including on a duplicate.
function reusable({ name, goal, role, profile, steps, clientId, contractType, rules, pause }: PlaybookInput): PlaybookInput {
  return { name, goal, role, profile, steps, clientId, contractType, rules, pause }
}

function Sequence({ input }: { input: PlaybookInput }) {
  const plan = useTranslations("reviewPlan")
  const attack = useTranslations("contractAttack")
  return <section className="plan-history">
    <h4>{plan("steps")}</h4>
    <ol>{input.steps.map((kind, i) => <li key={kind} className="pb-step">
      <span className="plan-number">{i + 1}</span>{plan("kind." + kind)}
    </li>)}</ol>
    <small>{plan("role")} · {attack(input.role)}{input.steps.includes("attack") &&
      <> · {attack("profiles." + input.profile + ".name")}</>}</small>
  </section>
}

function RuleFields({ rules, update }: { rules: PlaybookRule[]; update: (rules: PlaybookRule[]) => void }) {
  const t = useTranslations("playbooks")
  const fields = useRef<HTMLElement>(null)
  function edit(index: number, change: Partial<PlaybookRule>) {
    update(rules.map((rule, i) => i === index ? { ...rule, ...change } : rule))
  }
  function add() {
    update([...rules, { name: "", mode: "required", phrase: "", severity: "medium" }])
    requestAnimationFrame(() => fields.current?.querySelectorAll<HTMLInputElement>("[data-playbook-rule-name]")[rules.length]?.focus())
  }
  return <section className="plan-special" ref={fields}>
    <h4>{t("rules")} · {rules.length}/10</h4>
    <small>{t("ruleHelp")}</small>
    {rules.map((rule, index) => <fieldset className="pb-rule" key={index}>
      <legend className="sr-only">{t("ruleNumber", { number: index + 1 })}</legend>
      <div className="pb-step">
        <strong>{t("ruleNumber", { number: index + 1 })}</strong>
        <Button type="button" className="ml-auto" size="icon-sm" variant="ghost" data-playbook-remove-rule=""
          aria-label={t("removeRule", { number: index + 1 })} onClick={() => update(rules.filter((_, i) => i !== index))}>
          <Trash2 />
        </Button>
      </div>
      <label>{t("ruleName")}
        <input data-playbook-rule-name="" value={rule.name} required maxLength={100}
          onChange={event => edit(index, { name: event.target.value })} />
      </label>
      <div className="pb-columns">
        <label>{t("ruleKind")}
          <select data-playbook-rule-kind="" value={rule.mode}
            onChange={event => edit(index, { mode: event.target.value as PlaybookRule["mode"] })}>
            {(["required", "forbidden"] as const).map(mode => <option key={mode} value={mode}>{t("mode." + mode)}</option>)}
          </select>
        </label>
        <label>{t("severityLabel")}
          <select data-playbook-rule-severity="" value={rule.severity}
            onChange={event => edit(index, { severity: event.target.value as PlaybookRule["severity"] })}>
            {(["high", "medium", "low"] as const).map(level => <option key={level} value={level}>{t("severity." + level)}</option>)}
          </select>
        </label>
      </div>
      <label>{t("phrase")}
        <input data-playbook-rule-phrase="" value={rule.phrase} required maxLength={300}
          onChange={event => edit(index, { phrase: event.target.value })} />
      </label>
    </fieldset>)}
    <Button type="button" size="sm" variant="outline" disabled={rules.length >= 10} data-playbook-add-rule="" onClick={add}>
      <Plus data-icon="inline-start" />{t("addRule")}
    </Button>
  </section>
}

function Editor({ data, input, update, locked }: {
  data: PlaybookData; input: PlaybookInput; update: (change: Partial<PlaybookInput>) => void; locked: boolean
}) {
  const t = useTranslations("playbooks")
  return <fieldset className="pb-form" disabled={locked}>
    <label>{t("name")}
      <input data-playbook-name="" placeholder={t("example")} required maxLength={100} value={input.name}
        onChange={event => update({ name: event.target.value })} />
    </label>
    <label>{t("goal")}
      <textarea data-playbook-goal="" rows={3} value={input.goal} required maxLength={6000}
        onChange={event => update({ goal: event.target.value })} />
    </label>
    <small>{t("saveHint")}</small>
    <label>{t("scope")}
      <select data-playbook-client="" value={input.clientId ?? ""}
        onChange={event => update({ clientId: event.target.value || null })}>
        <option value="">{t("organisation")}</option>
        {data.clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
      </select>
    </label>
    {data.clients.length > 0 && <small>{t("clientHelp")}</small>}
    <label>{t("type")}
      <input data-playbook-type="" maxLength={160} value={input.contractType}
        onChange={event => update({ contractType: event.target.value })} />
    </label>
    <small>{t("typeHint")}</small>
    {data.contractType && input.contractType !== data.contractType &&
      <Button type="button" size="sm" variant="outline" onClick={() => update({ contractType: data.contractType })}>
        {t("thisType", { type: data.contractType })}
      </Button>}
    <Sequence input={input} />
    <small>{t("sequenceHint")}</small>
    <label>{t("pauseLabel")}
      <select data-playbook-pause="" value={input.pause}
        onChange={event => update({ pause: event.target.value as PlaybookInput["pause"] })}>
        {playbookPauses.map(mode => <option key={mode} value={mode}>{t("pause." + mode)}</option>)}
      </select>
    </label>
    <RuleFields rules={input.rules} update={rules => update({ rules })} />
  </fieldset>
}

export function AgentPlaybooks({ target, actorId, current, origin, available, onApply, close }: Props) {
  const t = useTranslations("playbooks")
  const plan = useTranslations("reviewPlan")
  const fmt = useFormatter()
  const [data, setData] = useState<PlaybookData>()
  const [error, setError] = useState<Failure>()
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<Playbook>()
  const [draft, setDraft] = useState<Draft>()
  const [confirm, setConfirm] = useState<"delete" | "replace">()
  const [notice, setNotice] = useState<"saved" | "deleted">()
  const [busy, setBusy] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const lock = useRef(false)
  const live = useRef(false)
  const { organisationId, projectId, contractId } = target

  function inspect(item?: Playbook) {
    setSelected(item)
    setDraft(undefined)
    setConfirm(undefined)
    setNotice(undefined)
  }
  function back() {
    if (confirm) setConfirm(undefined)
    else if (draft) setDraft(undefined)
    else if (selected) inspect()
    else close()
  }
  function begin(title: Draft["title"], source: PlaybookInput, base?: Playbook) {
    const input = reusable(source)
    if (title === "copy") input.name = t("copyName", { name: input.name }).slice(0, 100)
    if (title === "new") input.name = ""
    setNotice(undefined)
    setDraft({ id: base?.id ?? crypto.randomUUID(), title, base, input })
  }
  function fail(status: Failure) {
    if (draft && status === "unavailable") {
      setConfirm(undefined)
    } else {
      inspect()
      setData(undefined)
    }
    setError(status)
  }
  useEffect(() => {
    live.current = true
    let closed = false
    playbooks({ organisationId, projectId, contractId }, actorId, { action: "list" })
      .catch(() => ({ status: "unavailable" as const })).then(result => {
        if (closed) return
        if (result.status === "ok") setData(result.data)
        else setError(result.status)
      })
    return () => { live.current = false; closed = true }
  }, [organisationId, projectId, contractId, actorId])
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
    if (draft) body.current?.querySelector<HTMLInputElement>("[data-playbook-name]")?.focus()
    else body.current?.focus({ preventScroll: true })
  }, [draft?.title, selected?.id, error])

  async function send(command: PlaybookCommand) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const result = await playbooks(target, actorId, command)
      if (!live.current) return
      if (result.status !== "ok") return fail(result.status)
      setData(result.data)
      setError(undefined)
      if (command.action === "list" && draft) {
        // The write may already have committed. Reconcile its stable id and
        // exact version before retrying, including a newly created playbook.
        const item = result.data.items.find(entry => entry.id === draft.id)
        const version = draft.base?.version ?? 0
        if (item?.version === version + 1 && JSON.stringify(reusable(item)) === JSON.stringify(draft.input)) {
          inspect(item)
          setNotice("saved")
          setQuery("")
        } else if ((item?.version ?? 0) !== version) {
          fail("changed")
        }
        return
      }
      if (command.action === "list" || command.action === "delete") {
        inspect()
        if (command.action === "delete") setNotice("deleted")
        return
      }
      const item = result.data.items.find(item => item.id === command.id)
      if (!item) return fail("changed")
      if (command.action === "load") {
        if (item.version !== command.version || item.steps.some(step => !available.includes(step))) return fail("changed")
        onApply(item)
      } else {
        inspect(item)
        setNotice("saved")
        setQuery("")
      }
    } catch {
      if (live.current) fail("unavailable")
    } finally {
      lock.current = false
      if (live.current) setBusy(false)
    }
  }

  function save() {
    if (!draft || !validPlaybookInput(draft.input)) return
    if (draft.base && !confirm) return setConfirm("replace")
    void send({ action: "save", input: draft.input, id: draft.id, version: draft.base?.version ?? 0 })
  }

  const name = (item: PlaybookInput) => item.clientId ? data?.clients.find(c => c.id === item.clientId)?.name : t("organisation")
  const scope = (item: Playbook) => [name(item), item.contractType].filter(Boolean).join(" · ")
  const matches = (item: Playbook) => !!data?.contractType && normalise(item.contractType) === normalise(data.contractType)
  const found = data?.items.filter(item => normalise([item.name, scope(item), item.goal, ...item.rules.map(rule => rule.name)]
    .join(" ")).includes(normalise(query))).sort((a, b) => Number(matches(b)) - Number(matches(a)))
  const missing = selected?.steps.filter(kind => !available.includes(kind)) ?? []
  const original = origin && data?.items.find(item => item.id === origin.id && item.version === origin.version)
  const replacing = confirm === "replace" ? draft?.base : selected
  const title = draft?.title ?? (selected ? "open" : "library")
  return <section className="review-plan pb-library" data-review-plan="" data-playbook-library="" aria-label={t("library")} aria-busy={busy}>
    <header>
      <Button type="button" size="icon-sm" variant="ghost" data-playbook-back="" disabled={busy} onClick={back}
        aria-label={draft || selected ? t("back") : plan("title")}><ArrowLeft /></Button>
      <h3>{t(title)}</h3>
      {busy && <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" />}
    </header>
    <div ref={body} className="plan-body" tabIndex={-1}>
      {notice && <p className="pb-step pb-success" role="status"><Check size={16} aria-hidden="true" />{t(notice)}</p>}
      {error ? <>
        <p role="alert" data-playbook-error="">{t("errors." + error)}</p>
        <Button variant="outline" type="button" data-playbook-reload="" disabled={busy} size="sm" onClick={() => send({ action: "list" })}>
          <RotateCw data-icon="inline-start" />{t("reload")}
        </Button>
      </> : !data ? <p role="status">{t("loading")}</p> : draft ?
        <Editor data={data} input={draft.input} locked={busy || !!confirm}
          update={values => setDraft({ ...draft, input: { ...draft.input, ...values } })} /> :
        selected ? <article className="pb-detail" data-playbook-detail={selected.id}>
          <h4>{t("active", { name: selected.name, version: selected.version })}</h4>
          <p>{scope(selected)}</p>
          <small>{fmt.dateTime(new Date(selected.updatedAt), { dateStyle: "medium", timeStyle: "short" })} UTC</small>
          <p dir="auto" className="plan-goal">{selected.goal}</p>
          <Sequence input={selected} />
          {missing.length > 0 && <p role="alert" data-playbook-unavailable="">
            {plan("disabledTools", { names: missing.map(kind => plan("kind." + kind)).join(", ") })}
          </p>}
          <strong>{t("pauseLabel")}</strong>
          <p>{t("pause." + selected.pause)}</p>
          {selected.rules.length > 0 && <section className="plan-special">
            <h4>{t("rules")}</h4>
            {selected.rules.map((rule, i) => <div key={i}>
              <strong>{rule.name}</strong> · {t("severity." + rule.severity)}
              <p>{t("mode." + rule.mode)} · <q dir="auto">{rule.phrase}</q></p>
            </div>)}
            <small>{t("ruleHelp")}</small>
          </section>}
          <div className="plan-actions">
            <Button size="sm" type="button" variant="outline" disabled={busy || !!confirm} data-playbook-edit=""
              onClick={() => begin("edit", selected, selected)}><Pencil data-icon="inline-start" />{t("edit")}</Button>
            <Button size="sm" type="button" variant="outline" disabled={busy || !!confirm} data-playbook-copy=""
              onClick={() => begin("copy", selected)}><Copy data-icon="inline-start" />{t("copy")}</Button>
            <Button size="sm" type="button" variant="destructive" disabled={busy || !!confirm} data-playbook-delete=""
              onClick={() => setConfirm("delete")}><Trash2 data-icon="inline-start" />{t("delete")}</Button>
          </div>
        </article> : <>
          <p className="pb-step plan-info"><LockKeyhole size={14} aria-hidden="true" />{t("private")}</p>
          <Button type="button" size="sm" onClick={() => begin("new", current)} data-playbook-new=""
            disabled={busy || !current.steps.length || !name(current)}>
            <Plus data-icon="inline-start" />{t("create")}
          </Button>
          {original && <Button type="button" size="sm" variant="outline" data-playbook-replace=""
            disabled={busy || !current.steps.length} onClick={() => begin("replaceTitle", current, original)}>
            <Save data-icon="inline-start" />{t("replace", { name: original.name })}
          </Button>}
          {!current.steps.length && <small>{t("noSteps")}</small>}
          {data.items.length ? <>
            <label className="pb-search">
              <Search aria-hidden="true" size={15} /><input type="search" data-playbook-search="" value={query} aria-label={t("search")}
                placeholder={t("search")} onChange={event => setQuery(event.target.value)} />
            </label>
            <ul aria-label={t("library")}>
              {found?.map(item => <li key={item.id}>
                <Button type="button" variant="ghost" data-playbook-item={item.id} disabled={busy} onClick={() => inspect(item)}>
                  <span className="pb-summary">
                    <strong dir="auto">{t("active", { name: item.name, version: item.version })}</strong>
                    <span>{scope(item)}</span>
                    <small>{t("checks", { count: item.steps.length })} · {t("conditions", { count: item.rules.length })}</small>
                    {matches(item) && <small className="pb-step pb-success"><Check size={13} aria-hidden="true" />{t("matches")}</small>}
                  </span>
                  <ChevronRight data-icon="inline-end" />
                </Button>
              </li>)}
            </ul>
            {!found?.length && <p className="plan-info" role="status">{t("noMatches")}</p>}
          </> : <p className="plan-history">{t("empty")}</p>}
        </>}
    </div>
    {!error && (draft || selected) && <footer>
      {confirm && replacing ? <>
        <p role="status">{t(confirm === "delete" ? "confirmDelete" : "confirmSave", { name: replacing.name, version: replacing.version })}</p>
        <div className="plan-actions">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={back}>{t("cancel")}</Button>
          <Button type="button" size="sm" variant={confirm === "delete" ? "destructive" : "default"} data-playbook-confirm=""
            disabled={busy} onClick={() => confirm === "delete" ?
              send({ action: "delete", id: replacing.id, version: replacing.version }) : save()}>
            {t(confirm === "delete" ? "confirmRemove" : "confirmReplace")}
          </Button>
        </div>
      </> : draft ? <Button type="button" size="sm" disabled={busy || !validPlaybookInput(draft.input)}
        data-playbook-save="" onClick={save}><Save data-icon="inline-start" />{t(draft.base ? "saveChanges" : "save")}</Button>
        : selected && <>
          <small>{t("applyHint")}</small>
          <Button type="button" size="sm" disabled={busy || missing.length > 0} data-playbook-apply=""
            onClick={() => send({ action: "load", id: selected.id, version: selected.version })}>
            {t("apply")}<ArrowRight data-icon="inline-end" />
          </Button>
        </>}
    </footer>}
  </section>
}
