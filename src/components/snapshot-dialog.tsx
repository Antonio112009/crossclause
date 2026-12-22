// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState, type FormEvent } from "react"
import { Download, History, X } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { OrderedDraft } from "@/lib/contract"
import { compareSnapshots, listSnapshots, storeSnapshot, type LocalSnapshot } from "@/lib/snapshots"

export function SnapshotDialog({ draft, capture, download, exportBusy }: {
  draft: OrderedDraft
  capture?: () => OrderedDraft
  download: (draft: OrderedDraft) => Promise<boolean>
  exportBusy: boolean
}) {
  const t = useTranslations("editorSnapshot")
  const format = useFormatter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [versions, setVersions] = useState<LocalSnapshot[]>([])
  const [selectedId, setSelectedId] = useState<string>()
  const [name, setName] = useState("")
  const [notice, setNotice] = useState("")
  const [action, setAction] = useState("")
  const selected = versions.find(version => version.id === selectedId)
  const changes = selected ? compareSnapshots(selected.draft, draft) : []

  function refresh() {
    try {
      const { snapshots, unreadable } = listSnapshots(localStorage)
      setVersions(snapshots)
      setNotice(unreadable ? t("unreadable") : "")
      return snapshots
    } catch {
      setVersions([])
      setNotice(t("unavailable"))
      return []
    }
  }

  function show() {
    const loaded = refresh()
    setSelectedId(loaded[0]?.id)
    setName("")
    setAction("")
    dialog.current?.showModal()
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!capture) return
    if (!name.trim()) {
      setAction(t("nameRequired"))
      return
    }
    try {
      const id = crypto.randomUUID()
      storeSnapshot(localStorage, { id, name, createdAt: new Date().toISOString(), draft: capture() })
      refresh()
      setSelectedId(id)
      setName("")
      setAction(t("saved"))
    } catch {
      setAction(t("saveFailed"))
    }
  }

  async function exportVersion(version: LocalSnapshot) {
    setAction(t("preparing"))
    const downloaded = await download(version.draft)
    setAction(t(downloaded ? "started" : "exportFailed"))
  }

  return <>
    <Button className="print-control" variant="outline" aria-label={t("versions")} title={t("versions")}
      disabled={!capture} onClick={show}><History /><span>{t("versions")}</span></Button>
    <dialog aria-labelledby="snapshot-heading" className="snapshot-dialog" ref={dialog}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id="snapshot-heading">{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <div className="snapshot-body">
        <form className="snapshot-form" onSubmit={save}>
          <div>
            <label htmlFor="snapshot-name">{t("name")}</label>
            <input id="snapshot-name" name="snapshot-name" value={name}
              required maxLength={80} onChange={event => setName(event.target.value)} />
          </div>
          <Button type="submit">{t("save")}</Button>
        </form>
        {notice && <p className="snapshot-message">{notice}</p>}
        <p className="snapshot-message" role="status">{action}</p>
        <div className="snapshot-layout">
          <div className="snapshot-list" aria-label={t("list")}>
            {versions.length === 0 && <p className="snapshot-muted">{t("empty")}</p>}
            {versions.map(version => <button key={version.id} type="button" aria-pressed={version.id === selectedId}
              onClick={() => setSelectedId(version.id)}>
              <strong>{version.name}</strong>
              <time dateTime={version.createdAt}>{format.dateTime(new Date(version.createdAt), {
                dateStyle: "medium", timeStyle: "short", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              })}</time>
            </button>)}
          </div>
          {selected && <section className="snapshot-comparison" aria-label={t("comparison")}>
            <div className="snapshot-selected">
              <h3>{selected.name}</h3>
              <Button variant="outline" disabled={exportBusy} onClick={() => exportVersion(selected)}>
                <Download /> {t("download")}
              </Button>
            </div>
            <h4>{t("changes")}</h4>
            {changes.length === 0 && <p className="snapshot-muted">{t("unchanged")}</p>}
            {changes.map(change => <details key={change.id}>
              <summary>{change.title} <span>{change.kinds.map(kind => t(`kinds.${kind}`)).join(", ")}</span></summary>
              <div className="snapshot-text">
                {change.previous && <div><h5>{t("savedClause", { number: change.previous.number })}</h5><p>{change.previous.text}</p></div>}
                {change.current && <div><h5>{t("currentClause", { number: change.current.number })}</h5><p>{change.current.text}</p></div>}
              </div>
            </details>)}
          </section>}
        </div>
      </div>
    </dialog>
  </>
}
