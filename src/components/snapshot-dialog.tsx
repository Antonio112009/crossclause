// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState, type FormEvent } from "react"
import { Download, History, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { OrderedDraft } from "@/lib/contract"
import { compareSnapshots, listSnapshots, storeSnapshot, type LocalSnapshot } from "@/lib/snapshots"

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" })

export function SnapshotDialog({ draft, capture, download, exportBusy }: {
  draft: OrderedDraft
  capture?: () => OrderedDraft
  download: (draft: OrderedDraft) => Promise<boolean>
  exportBusy: boolean
}) {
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
      setNotice(unreadable ? "Some saved versions could not be opened." : "")
      return snapshots
    } catch {
      setVersions([])
      setNotice("Saved versions are unavailable in this browser.")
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
      setAction("Enter a version name.")
      return
    }
    try {
      const id = crypto.randomUUID()
      storeSnapshot(localStorage, { id, name, createdAt: new Date().toISOString(), draft: capture() })
      refresh()
      setSelectedId(id)
      setName("")
      setAction("Version saved.")
    } catch {
      setAction("Could not save this version. Try again.")
    }
  }

  async function exportVersion(version: LocalSnapshot) {
    setAction("Preparing DOCX…")
    const downloaded = await download(version.draft)
    setAction(downloaded ? "DOCX download started." : "Could not export this version. Try again.")
  }

  return <>
    <Button className="print-control" variant="outline" aria-label="Versions" title="Versions"
      disabled={!capture} onClick={show}><History /><span>Versions</span></Button>
    <dialog aria-labelledby="snapshot-heading" className="snapshot-dialog" ref={dialog}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id="snapshot-heading">Saved versions</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close versions" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <div className="snapshot-body">
        <form className="snapshot-form" onSubmit={save}>
          <div>
            <label htmlFor="snapshot-name">Version name</label>
            <input id="snapshot-name" name="snapshot-name" value={name}
              required maxLength={80} onChange={event => setName(event.target.value)} />
          </div>
          <Button type="submit">Save version</Button>
        </form>
        {notice && <p className="snapshot-message">{notice}</p>}
        <p className="snapshot-message" role="status">{action}</p>
        <div className="snapshot-layout">
          <div className="snapshot-list" aria-label="Saved snapshots">
            {versions.length === 0 && <p className="snapshot-muted">Save a version to compare it with the current draft.</p>}
            {versions.map(version => <button key={version.id} type="button" aria-pressed={version.id === selectedId}
              onClick={() => setSelectedId(version.id)}>
              <strong>{version.name}</strong>
              <time dateTime={version.createdAt}>{dateFormat.format(new Date(version.createdAt))}</time>
            </button>)}
          </div>
          {selected && <section className="snapshot-comparison" aria-label="Changes since the selected version">
            <div className="snapshot-selected">
              <h3>{selected.name}</h3>
              <Button variant="outline" disabled={exportBusy} onClick={() => exportVersion(selected)}>
                <Download /> Download DOCX
              </Button>
            </div>
            <h4>Changes in current draft</h4>
            {changes.length === 0 && <p className="snapshot-muted">The current draft matches this version.</p>}
            {changes.map(change => <details key={change.id}>
              <summary>{change.title} <span>{change.kinds.join(", ")}</span></summary>
              <div className="snapshot-text">
                {change.previous && <div><h5>Saved clause {change.previous.number}</h5><p>{change.previous.text}</p></div>}
                {change.current && <div><h5>Current clause {change.current.number}</h5><p>{change.current.text}</p></div>}
              </div>
            </details>)}
          </section>}
        </div>
      </div>
    </dialog>
  </>
}
