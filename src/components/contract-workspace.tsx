// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState, type MouseEvent, type SyntheticEvent } from "react"
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react"
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bold, Check, ChevronRight, CircleAlert, FileText,
  Italic, Link2, ListTree, PanelRight, Redo2, Undo2, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  clauseAt, clauseStart, draftFromEditor, editorDocument, excerpt, extensions, isTarget,
  initialOrder, moveClauseInEditor, readDraft, references, sample, storageKey, targetLabel, targets,
  type ClauseId, type OrderedDraft, type Target,
} from "@/lib/contract"

type SaveState = "ready" | "saved" | "failed" | "recover"
type Hint = { target: Target; edge: number; left: number; above: boolean }

function referenceButton(event: SyntheticEvent) {
  return event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>("button[data-reference]")
    : null
}

function Toolbar({ editor }: { editor: Editor | null }) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => editor && ({
      bold: editor.isActive("bold"), italic: editor.isActive("italic"),
      undo: editor.can().undo(), redo: editor.can().redo(),
    }),
  })

  return <div className="toolbar-controls" aria-label="Editing controls">
    <Button size="icon-sm" variant="ghost" aria-label="Undo" title="Undo" disabled={!state?.undo}
      onClick={() => editor?.chain().focus().undo().run()}><Undo2 /></Button>
    <Button size="icon-sm" variant="ghost" aria-label="Redo" title="Redo" disabled={!state?.redo}
      onClick={() => editor?.chain().focus().redo().run()}><Redo2 /></Button>
    <span className="tool-divider" />
    <Button size="icon-sm" variant="ghost" aria-label="Bold" title="Bold" disabled={!editor}
      aria-pressed={state?.bold ?? false} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold /></Button>
    <Button size="icon-sm" variant="ghost" aria-label="Italic" title="Italic" disabled={!editor}
      aria-pressed={state?.italic ?? false} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic /></Button>
  </div>
}

function RestoreDraft({ children }: { children: (draft: OrderedDraft, recovered: boolean) => React.ReactNode }) {
  const [restored, setRestored] = useState<{ draft: OrderedDraft; recovered: boolean } | null>(null)
  useEffect(() => {
    try {
      setRestored({ draft: readDraft(localStorage.getItem(storageKey)), recovered: false })
    } catch {
      setRestored({ draft: { order: initialOrder, clauses: sample }, recovered: true })
    }
  }, [])

  return restored ? children(restored.draft, restored.recovered) : <div className="loading" role="status">Opening agreement…</div>
}

export function ContractWorkspace() {
  return <RestoreDraft>{(draft, recovered) => <Workspace initial={draft} recovered={recovered} />}</RestoreDraft>
}

function Workspace({ initial, recovered }: { initial: OrderedDraft; recovered: boolean }) {
  const [draft, setDraft] = useState(initial)
  const [saveState, setSaveState] = useState<SaveState>(recovered ? "recover" : "ready")
  const [active, setActive] = useState<ClauseId>(initial.order[0])
  const [trail, setTrail] = useState<Target[]>([])
  const [hint, setHint] = useState<Hint | null>(null)
  const [inspectorVisible, setInspectorVisible] = useState(true)
  const [mobileInspector, setMobileInspector] = useState(false)
  const [outlineVisible, setOutlineVisible] = useState(false)
  const latest = useRef(initial)
  const source = useRef<HTMLElement | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const inspector = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const inspectorScroll = useRef<number[]>([])
  const pendingScroll = useRef(0)
  const viewed = trail.at(-1)
  const editor = useEditor({
    content: editorDocument(initial),
    extensions,
    immediatelyRender: false,
    editorProps: { attributes: { "aria-label": "Agreement text", role: "textbox", "aria-multiline": "true" } },
    onUpdate: ({ editor }) => {
      latest.current = draftFromEditor(editor.state.doc)
      setDraft(latest.current)
      save(latest.current)
    },
    onSelectionUpdate: ({ editor }) => syncOutline(editor),
    onFocus: ({ editor }) => syncOutline(editor),
  })

  function syncOutline(editor: Editor) {
    const id = clauseAt(editor.state.selection.$head)
    if (id) setActive(id)
  }

  useEffect(() => {
    if (saveState !== "failed") return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [saveState])

  useEffect(() => {
    if (trail.length) {
      heading.current?.focus({ preventScroll: true })
      if (inspector.current) inspector.current.scrollTop = pendingScroll.current
    }
  }, [trail])

  function save(next: OrderedDraft) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 2, ...next }))
      setSaveState("saved")
    } catch {
      setSaveState("failed")
    }
  }

  function openTarget(target: Target, origin?: HTMLElement) {
    setHint(null)
    setInspectorVisible(true)
    setMobileInspector(true)
    setOutlineVisible(false)
    if (origin && !trail.length) {
      source.current = origin
      if (origin.dataset.reference) origin.dataset.inspecting = "true"
      inspectorScroll.current = []
    } else {
      inspectorScroll.current.push(inspector.current?.scrollTop ?? 0)
    }
    pendingScroll.current = 0
    const previous = trail.indexOf(target)
    if (previous < 0) setTrail([...trail, target])
    else {
      inspectorScroll.current.length = previous
      setTrail(trail.slice(0, previous + 1))
    }
  }

  function closeInspector() {
    setTrail([])
    setMobileInspector(false)
    const desktop = window.matchMedia("(min-width: 1050px)").matches
    if (desktop && !trail.length) setInspectorVisible(false)
    const origin = source.current
    source.current = null
    if (!origin) return
    delete origin.dataset.inspecting

    const card = origin.dataset.target
    requestAnimationFrame(() => {
      if (origin.isConnected && origin.getClientRects().length) {
        origin.focus({ preventScroll: true })
      } else if (desktop && isTarget(card)) {
        const restored = inspector.current?.querySelector<HTMLButtonElement>('[data-target="' + card + '"]')
        restored?.focus({ preventScroll: true })
      } else {
        document.querySelector<HTMLButtonElement>('[aria-label="Toggle inspector"]')?.focus({ preventScroll: true })
      }
    })
  }

  function back() {
    if (trail.length < 2) {
      closeInspector()
      return
    }
    pendingScroll.current = inspectorScroll.current.pop() ?? 0
    setTrail(trail => trail.slice(0, -1))
  }

  function showHint(event: SyntheticEvent) {
    const button = referenceButton(event)
    const target = button?.dataset.reference
    if (!button || button.dataset.inspecting || !isTarget(target)) return
    const box = button.getBoundingClientRect()
    const above = window.innerHeight - box.bottom < 132
    setHint({
      target,
      above,
      edge: above ? window.innerHeight - box.top + 8 : box.bottom + 8,
      left: Math.max(12, Math.min(box.left, window.innerWidth - 304)),
    })
  }

  function openFromDocument(event: MouseEvent) {
    const button = referenceButton(event)
    const target = button?.dataset.reference
    if (button && isTarget(target)) {
      event.preventDefault()
      openTarget(target, button)
    }
  }

  function selectClause(id: ClauseId) {
    if (!editor) return
    const position = clauseStart(editor.state.doc, id)
    if (position === undefined) return

    if (source.current) delete source.current.dataset.inspecting
    source.current = null
    setTrail([])
    setHint(null)
    setOutlineVisible(false)
    setMobileInspector(false)
    editor.commands.setTextSelection(position)
    editor.view.focus()
    setActive(id)
    scrollToClause(id)
  }

  function scrollToClause(id: ClauseId) {
    if (!editor) return
    const scroller = canvas.current
    const section = editor.view.dom.querySelector('[data-clause="' + id + '"]')
    if (scroller && section) {
      scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 18
    }
  }

  function reorder(direction: -1 | 1) {
    if (!editor || !moveClauseInEditor(editor, active, direction)) return
    if (source.current) delete source.current.dataset.inspecting
    source.current = null
    setTrail([])
    setHint(null)
    setOutlineVisible(false)
    setMobileInspector(false)
    editor.view.focus()
    scrollToClause(active)
  }

  const context = viewed ? targets[viewed].clause : active
  const related = references(draft.clauses[context]).filter(target => target !== viewed)
  const contextTitle = targets[context].title
  const activeIndex = draft.order.indexOf(active)

  return <div className="workspace"
    onKeyDown={event => {
      if (event.key !== "Escape") return
      if (viewed || mobileInspector) closeInspector()
      else if (outlineVisible) setOutlineVisible(false)
      setHint(null)
    }}>
    <header className="topbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">C<span>.</span></span>Crossclause</div>
      <div className="breadcrumbs"><span>Studio workspace</span><ChevronRight /><span>Contracts</span></div>
      <div className="header-end"><span className="sample-label">Sample workspace</span><span className="avatar" aria-label="Local workspace">CC</span></div>
    </header>

    <header className="document-bar">
      <div className="document-name">
        <span className="file-icon"><FileText size={21} /></span>
        <div><h1>Services Agreement</h1><p>Northbank Studio Ltd <span>·</span> Alder Works Ltd</p></div>
      </div>
      <div className="document-actions">
        <span className="save-status" role="status" data-error={saveState === "failed" || saveState === "recover"}>
          {saveState === "ready" || saveState === "saved" ? <Check /> : <CircleAlert />}
          {saveState === "ready" ? "Local draft" : saveState === "saved" ? "Saved locally" : saveState === "failed" ? "Could not save" : "Sample loaded"}
        </span>
        {saveState === "failed" && <Button variant="outline" onClick={() => save(latest.current)}>Retry</Button>}
        <Button className="outline-toggle" variant="outline" size="icon" aria-label="Toggle outline" aria-expanded={outlineVisible}
          onClick={() => { setOutlineVisible(!outlineVisible); setMobileInspector(false) }}><ListTree /></Button>
        <Button variant="outline" size="icon" aria-label="Toggle inspector" title="Toggle inspector"
          onClick={event => {
            if (window.matchMedia("(min-width: 1050px)").matches) {
              if (inspectorVisible) { closeInspector(); setInspectorVisible(false) }
              else setInspectorVisible(true)
            } else if (mobileInspector) closeInspector()
            else { source.current = event.currentTarget; setMobileInspector(true); setOutlineVisible(false) }
          }}><PanelRight /></Button>
      </div>
    </header>

    <div className="work-area" data-inspector={inspectorVisible}>
      <nav className="outline-pane" aria-label="Document outline" data-open={outlineVisible}>
        <div className="pane-label"><ListTree size={16} /><h2>Outline</h2></div>
        <div className="outline-items">
          {draft.order.map((id, index) => <button key={id} type="button" className="outline-item"
            aria-current={active === id ? "location" : undefined} onClick={() => selectClause(id)}>
            <span>{String(index + 1).padStart(2, "0")}</span><span>{targets[id].title}</span>
          </button>)}
        </div>
        <div className="outline-footer">
          <span className="outline-count"><FileText size={15} />{draft.order.length} clauses</span>
          <div className="outline-move" aria-label="Move the selected clause">
            <Button size="icon-sm" variant="ghost" disabled={!editor || activeIndex <= 0}
              aria-label="Move selected clause up" title="Move selected clause up" onClick={() => reorder(-1)}><ArrowUp /></Button>
            <Button size="icon-sm" variant="ghost" disabled={!editor || activeIndex >= draft.order.length - 1}
              aria-label="Move selected clause down" title="Move selected clause down" onClick={() => reorder(1)}><ArrowDown /></Button>
          </div>
        </div>
      </nav>

      <main className="editor-area" aria-label="Contract editor">
        <div className="editor-bar"><Toolbar editor={editor} /><span>Editing</span></div>
        <div className="canvas" ref={canvas} onScroll={() => setHint(null)} data-testid="canvas">
          <article className="paper"
            onMouseDown={event => { if (referenceButton(event)) event.preventDefault() }}
            onKeyDownCapture={event => {
              const button = referenceButton(event)
              const target = button?.dataset.reference
              if (button && isTarget(target) && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault()
                event.stopPropagation()
                openTarget(target, button)
              }
            }}
            onClick={openFromDocument} onMouseOver={showHint} onFocus={showHint}
            onMouseOut={() => setHint(null)} onBlur={() => setHint(null)}>
            <header className="paper-header">
              <p className="paper-kicker">Commercial agreement</p>
              <h2>Services Agreement</h2>
              <p className="parties">Northbank Studio Ltd <span>and</span> Alder Works Ltd</p>
            </header>
            {saveState === "recover" && <p className="recovery">The browser draft could not be opened. Editing this sample will replace the previous local draft.</p>}
            <EditorContent editor={editor} className="editor-document" />
          </article>
        </div>
      </main>

      <aside className="inspector" ref={inspector} aria-label="Reference inspector" data-open={mobileInspector}>
        <div className="pane-label">
          <Link2 size={16} /><h2>References</h2>
          <Button size="icon-xs" variant="ghost" aria-label="Close inspector" onClick={closeInspector}><X /></Button>
        </div>
        <div className="inspector-body">
          {viewed ? <>
            <Button className="-ml-2 mb-4" variant="ghost" size="sm" onClick={back}><ArrowLeft />Back</Button>
            <p className="eyebrow">{targetLabel(viewed, draft.order)}</p>
            <h3 ref={heading} tabIndex={-1}>{targets[viewed].title}</h3>
            <p className="passage">{excerpt(draft.clauses[context], draft.order)}</p>
            <Button variant="outline" onClick={() => selectClause(context)}><ArrowDown />Go to clause</Button>
          </> : <>
            <p className="eyebrow">Current clause</p>
            <h3>{contextTitle}</h3>
          </>}
          <div className="linked">
            <h4>Linked from this clause</h4>
            {related.length === 0 && <p className="empty-links">No outgoing references.</p>}
            {related.map(target => <button key={target} type="button" className="reference-card" data-target={target}
              onClick={event => openTarget(target, event.currentTarget)}>
              <span className="reference-card-label">{targetLabel(target, draft.order)}</span>
              <span className="reference-card-title">{targets[target].title}<ArrowRight size={16} /></span>
            </button>)}
          </div>
        </div>
      </aside>
    </div>
    {hint && hint.target !== trail[0] && <div className="reference-hint" style={{ [hint.above ? "bottom" : "top"]: hint.edge, left: hint.left }} aria-hidden="true">
      <span className="reference-hint-label">{targetLabel(hint.target, draft.order)}</span>
      <strong>{targets[hint.target].title}</strong><p>{excerpt(draft.clauses[targets[hint.target].clause], draft.order)}</p>
    </div>}
  </div>
}
