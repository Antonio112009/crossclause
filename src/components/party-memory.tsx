// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { BookOpen, Check, Link2Off, LockKeyhole, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type {
  MemoryData, MemoryFact, MemoryInput, MemoryOperation, PartyFact, RunContractTest, SavedTest, TestRef,
} from "@/lib/contract-tests"

type Target = { draft?: PartyFact; facts?: PartyFact[]; use?: (facts: PartyFact[]) => void }
type Draft = { ref?: TestRef; kind: PartyFact["kind"]; text: string; source: string }
type Problem = "stale" | "invalid" | "limit" | "denied" | "unavailable"

function clientLabel(client: MemoryData["clients"][number], clients: MemoryData["clients"]) {
  return clients.some(entry => entry.id !== client.id && entry.name === client.name)
    ? client.name + " · " + client.id.slice(0, 8) : client.name
}

function snapshot({ id, version, text, kind, source, clientId }: MemoryFact): PartyFact {
  return { memory: { id, version }, party: clientId ? "client" : "company", text, kind, source }
}

// Preserve partially entered facts and bind a typed copy only on explicit selection.
function mergeFacts(facts: PartyFact[], selected: MemoryFact[]) {
  const result = [...facts]
  for (const entry of selected) {
    const copy = snapshot(entry)
    const match = result.findIndex(fact => !fact.memory && fact.party === copy.party && fact.kind === copy.kind &&
      fact.text.trim() === copy.text && fact.source.trim() === copy.source)
    const slot = match >= 0 ? match : result.findIndex(fact => !fact.memory && !fact.text.trim() && !fact.source.trim())
    if (slot >= 0) result[slot] = copy
    else result.push(copy)
  }
  return result
}

export function MemoryLink({ refData, data, detach, apply }: {
  refData: TestRef
  data?: MemoryData
  detach?: () => void
  apply?: (fact: PartyFact) => void
}) {
  const t = useTranslations("contractTests")
  const entry = data?.facts.find(item => item.id === refData.id)
  const profile = data?.clients.find(client => client.id === entry?.clientId)
  const newer = entry && entry.version !== refData.version
  return <div className="ct-memory-link" data-memory-link="">
    <div className="ct-row">
      <p className="ct-hint"><BookOpen aria-hidden="true" />{t("memory.link", { version: refData.version })}
        {profile && data && <> · <bdi>{clientLabel(profile, data.clients)}</bdi></>}
      </p>
      {detach && <Button type="button" data-memory-detach="" variant="ghost" size="sm" onClick={detach}>
        <Link2Off data-icon="inline-start" aria-hidden="true" />{t("memory.detach")}
      </Button>}
    </div>
    {detach && <p className="ct-hint">{t("memory.detached")}</p>}
    {data && !entry && <p className="ct-caution" data-memory-missing="">{t("memory.missing")}</p>}
    {newer && <div className="ct-caution" data-memory-newer="">
      <strong>{t("memory.newer")} · {t(entry.kind)}</strong>
      <p dir="auto">{entry.text}</p>
      {entry.source && <p>{t("sourceLabel")} · <bdi>{entry.source}</bdi></p>}
      {apply && <Button type="button" size="sm" variant="outline" data-memory-accept="" onClick={() => apply(snapshot(entry))}>
        {t("memory.accept", { version: entry.version })}
      </Button>}
    </div>}
  </div>
}

export function usePartyMemory(manage: RunContractTest, chosen: SavedTest | undefined, failure: string | undefined, focus: number, changed: () => void) {
  const [data, update] = useState<MemoryData>()
  const [target, open] = useState<Target>()
  useEffect(() => {
    if (target) return
    if (failure === "denied" || failure === "withheld") {
      update(undefined)
      return
    }
    if (!chosen?.definition.facts.some(fact => fact.memory) && failure !== "memoryChanged") return
    let active = true
    void manage({ action: "memory" }).then(response => {
      if (active) update(response.status === "memory" ? response : undefined)
    }).catch(() => { if (active) update(undefined) })
    return () => { active = false }
  }, [manage, chosen, target, failure, focus])
  return {
    data, open,
    panel: target && <PartyMemory target={target} manage={manage} update={update} changed={changed} close={() => open(undefined)} />,
  }
}

function PartyMemory({ target, manage, update, changed, close }: {
  target: Target
  manage: RunContractTest
  update: (data?: MemoryData) => void
  changed: () => void
  close: () => void
}) {
  const t = useTranslations("contractTests")
  const locale = useLocale()
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const dirty = useRef(false)
  const generation = useRef(0)
  const [data, setData] = useState<MemoryData>()
  const [profile, choose] = useState(target.draft?.party === "client" ? "" : "company")
  const [search, filter] = useState("")
  const [selected, select] = useState<MemoryFact[]>([])
  const [draft, edit] = useState<Draft | undefined>(target.draft)
  const [removing, remove] = useState<MemoryFact>()
  const [pending, wait] = useState<MemoryOperation["action"]>()
  const [error, fail] = useState<Problem>()
  const [notice, notify] = useState<"saved" | "forgotten">()
  const clientId = profile === "company" ? null : profile
  const busy = !!pending
  const choices = data?.facts.filter(fact => fact.clientId === clientId) ?? []
  const filtered = choices.filter(fact => (fact.text + " " + fact.source).toLocaleLowerCase(locale)
    .includes(search.trim().toLocaleLowerCase(locale)))
  const combined = mergeFacts(target.facts ?? [], selected)
  const otherClient = !!clientId && combined.some(copy => {
    const existing = data?.facts.find(fact => fact.id === copy.memory?.id)
    return existing?.clientId && existing.clientId !== clientId
  })
  const canDiscard = () => !dirty.current || window.confirm(t("memory.discard"))
  const saving = busy && pending !== "memory"
  const leave = () => { if (!saving && canDiscard()) close() }

  function reset() {
    edit(undefined)
    remove(undefined)
    fail(undefined)
    notify(undefined)
    dirty.current = false
  }
  async function request(task: MemoryOperation) {
    const token = ++generation.current
    wait(task.action)
    fail(undefined)
    notify(undefined)
    try {
      const result = await manage(task)
      if (token !== generation.current) return
      if (result.status === "memory") {
        setData(result)
        update(result)
        if (clientId && !result.clients.some(client => client.id === clientId)) choose("")
        // Never select changed facts in place of the versions the editor saw.
        select(previous => previous.filter(item => result.facts.some(next => next.id === item.id && next.version === item.version)))
        if (task.action !== "memory") {
          reset()
          filter("")
          notify(task.action === "remember" ? "saved" : "forgotten")
          changed()
        }
      } else {
        const status = result.status
        if (status === "denied" || status === "stale") {
          setData(undefined)
          update(undefined)
          select([])
        }
        fail(status === "invalid" || status === "limit" || status === "stale" || status === "denied" ? status : "unavailable")
      }
    } catch {
      if (token === generation.current) fail("unavailable")
    } finally {
      if (token === generation.current) wait(undefined)
    }
  }

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    void request({ action: "memory" })
    return () => {
      generation.current++
      modal.close()
    }
  }, [])
  useLayoutEffect(() => {
    if (error || notice || draft || removing) content.current?.scrollTo(0, 0)
  }, [error, notice, draft?.ref, !!draft, removing])

  return <dialog ref={dialog} className="ct-memory" data-memory-dialog="" aria-labelledby={title}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); leave() }}>
    <header>
      <div>
        <h3 id={title}>{t("memory.title")}</h3>
        <p className="ct-hint"><LockKeyhole aria-hidden="true" />{t("memory.private")}</p>
      </div>
      <Button type="button" size="icon" variant="ghost" disabled={saving} data-memory-close="" aria-label={t("memory.close")}
        onClick={leave}><X aria-hidden="true" /></Button>
    </header>
    <div className="ct-content" ref={content}>
      {pending && <p role="status">{t(pending === "memory" ? "memory.loading" : "memory.busy")}</p>}
      {notice && <p role="status">{t("memory." + notice)} {notice === "saved" && target.use && t("memory.selectSaved")}</p>}
      {error && <div role="alert" data-memory-error={error}>
        <p>{t("memory." + error)}</p>
        <Button type="button" size="sm" variant="outline" data-memory-reload="" onClick={() => {
          if (canDiscard()) { reset(); void request({ action: "memory" }) }
        }}><RefreshCw data-icon="inline-start" aria-hidden="true" />{t("memory.reload")}</Button>
      </div>}
      {data && <fieldset disabled={busy}>
        <div className="ct-row">
          <label>{t("memory.profile")}
            <select data-memory-profile="" value={profile} disabled={!!draft?.ref || !!removing}
              onChange={e => { choose(e.target.value); filter(""); notify(undefined) }}>
              {!profile && <option value="" disabled>{t("memory.pickClient")}</option>}
              <option value="company">{t("company")}</option>
              {data.clients.map(client => <option key={client.id} value={client.id}>{clientLabel(client, data.clients)}</option>)}
            </select>
          </label>
          {!draft && !removing && <Button type="button" variant="outline" data-memory-new="" disabled={!profile}
            onClick={() => { reset(); edit({ text: "", source: "", kind: "unknown" }) }}>
            <Plus data-icon="inline-start" aria-hidden="true" />{t("memory.new")}
          </Button>}
        </div>
        {!data.clients.length && <p className="ct-hint">{t("memory.noClients")}</p>}
        {draft ? <form onChange={() => { dirty.current = true }} onSubmit={e => {
          e.preventDefault()
          if (!profile || !draft.text.trim() || busy) return
          const fact: MemoryInput = { clientId, kind: draft.kind, text: draft.text.trim(), source: draft.source.trim() }
          void request({ action: "remember", fact, ...(draft.ref && { ref: draft.ref }) })
        }}>
          <h4>{t(draft.ref ? "memory.edit" : "memory.new")}</h4>
          <p className="ct-hint">{t("memory.reusable")}</p>
          <label>{t("memory.statement")}
            <textarea required data-memory-text="" rows={3} maxLength={400} value={draft.text}
              onChange={e => edit({ ...draft, text: e.target.value })} />
          </label>
          <div className="ct-fields">
            <label>{t("sourceLabel")}
              <input data-memory-source="" maxLength={200} placeholder={t("sourceHint")} value={draft.source}
                onChange={e => edit({ ...draft, source: e.target.value })} />
            </label>
            <label>{t("kind")}
              <select data-memory-kind="" value={draft.kind}
                onChange={e => edit({ ...draft, kind: e.target.value as Draft["kind"] })}>
                {(["unknown", "confirmed", "hypothetical"] as const).map(kind => <option key={kind} value={kind}>{t(kind)}</option>)}
              </select>
            </label>
          </div>
          <div className="ct-row">
            <Button type="button" variant="ghost" onClick={() => { if (canDiscard()) reset() }}>{t("cancel")}</Button>
            <Button type="submit" data-memory-save="" disabled={!profile || !draft.text.trim()}>{t("memory.save")}</Button>
          </div>
        </form> : removing ? <div className="ct-memory-confirm">
          <h4>{t("memory.confirm")}</h4>
          <p dir="auto">{removing.text}</p>
          <p className="ct-caution">{t("memory.kept")}</p>
          <div className="ct-row">
            <Button type="button" variant="ghost" onClick={reset}>{t("cancel")}</Button>
            <Button type="button" data-memory-confirm="" variant="destructive" onClick={() =>
              void request({ action: "forget", ref: { id: removing.id, version: removing.version } })}>{t("memory.delete")}</Button>
          </div>
        </div> : <>
          {otherClient && <p className="ct-caution">{t("memory.oneClient")}</p>}
          {choices.length > 3 && <input type="search" aria-label={t("memory.search")} value={search}
            placeholder={t("memory.search")} onChange={e => filter(e.target.value)} />}
          {!filtered.length && <p className="ct-hint">{t(choices.length ? "memory.noMatches" : "memory.empty")}</p>}
          <ul>
            {filtered.map(fact => {
              const linked = target.facts?.some(item => item.memory?.id === fact.id)
              const checked = selected.some(item => item.id === fact.id)
              return <li key={fact.id} data-memory-entry="">
                <div>
                  <p className="ct-hint">{t(fact.kind)} · {t("memory.revision", {
                    version: fact.version, date: new Date(fact.updated).toLocaleDateString(locale),
                  })}</p>
                  <p dir="auto">{fact.text}</p>
                  {fact.source && <p className="ct-hint">{t("sourceLabel")} · <bdi>{fact.source}</bdi></p>}
                  {target.use && (linked ? <p className="ct-hint">{t("memory.chosen")}</p> :
                    <label className="ct-memory-check">
                      <input type="checkbox" data-memory-select="" checked={checked} disabled={!checked && otherClient}
                        onChange={() => select(checked ? selected.filter(item => item.id !== fact.id) : [...selected, fact])} />
                      {t("memory.select")}<span className="sr-only"> · {fact.text}</span>
                    </label>)}
                </div>
                <Button type="button" size="icon" variant="ghost" data-memory-edit="" aria-label={t("memory.edit") + " · " + fact.text} onClick={() => {
                  reset()
                  edit({ ref: { id: fact.id, version: fact.version }, text: fact.text, source: fact.source, kind: fact.kind })
                }}><Pencil aria-hidden="true" /></Button>
                <Button type="button" size="icon" variant="ghost" data-memory-forget="" aria-label={t("memory.delete") + " · " + fact.text}
                  onClick={() => { reset(); remove(fact) }}><Trash2 aria-hidden="true" /></Button>
              </li>
            })}
          </ul>
        </>}
      </fieldset>}
    </div>
    {target.use && data && !draft && !removing && <footer>
      {combined.length > 8 && <p role="alert" className="ct-caution">{t("memory.max")}</p>}
      <Button type="button" data-memory-use="" disabled={!selected.length || combined.length > 8 || busy}
        onClick={() => { target.use?.(combined); close() }}>
        <Check data-icon="inline-start" aria-hidden="true" />{t("memory.use", { count: selected.length })}
      </Button>
    </footer>}
  </dialog>
}
