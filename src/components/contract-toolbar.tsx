// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState, type RefObject } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Bold, Combine, Italic, Link2, List, ListOrdered, Redo2, Scissors, TextQuote, Type, Undo2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { ClauseLinkDialog } from "@/components/clause-link-dialog"
import { DependencyDialog } from "@/components/dependent-wording"
import { EditorMenu } from "@/components/editor-menu"
import { InsertCommands } from "@/components/insert-commands"
import { MergeClauseDialog } from "@/components/merge-clause-dialog"
import { SplitClauseDialog } from "@/components/split-clause-dialog"
import type { OrderedDraft } from "@/lib/contract"
import type { TextVariableSources } from "@/lib/text-variables"

export function ContractToolbar({ editor, draft, openClauseForm, splitTrigger, mergeTrigger, dependencyTrigger, variableSources, contractReferences }: {
  editor: Editor | null
  draft: OrderedDraft
  openClauseForm: (position: number, kind: "add" | "rename") => void
  splitTrigger: RefObject<HTMLButtonElement | null>
  mergeTrigger: RefObject<HTMLButtonElement | null>
  dependencyTrigger: RefObject<HTMLButtonElement | null>
  variableSources?: TextVariableSources
  contractReferences?: { href: string; onLinked: () => void }
}) {
  const t = useTranslations("contractEditor.toolbar")
  const linkText = useTranslations("clauseLink")
  const splitText = useTranslations("splitClause")
  const mergeText = useTranslations("mergeClause")
  const linkTrigger = useRef<HTMLButtonElement>(null)
  const [unavailable, setUnavailable] = useState({ split: false, merge: false })
  const state = useEditorState({
    editor,
    selector: ({ editor }) => editor && ({
      bold: editor.isActive("bold"), italic: editor.isActive("italic"),
      bulleted: editor.isActive("bulletList"), numbered: editor.isActive("orderedList"),
      undo: editor.can().undo(), redo: editor.can().redo(),
    }),
  })

  function runHistory(action: "undo" | "redo") {
    if (!editor) return
    editor.view.focus()
    editor.commands[action]()
  }

  const formats = [
    { id: "bold", label: t("bold"), icon: Bold, checked: state?.bold ?? false, run: () => { editor?.chain().focus().toggleBold().run() } },
    { id: "italic", label: t("italic"), icon: Italic, checked: state?.italic ?? false, run: () => { editor?.chain().focus().toggleItalic().run() } },
    { id: "bulleted", label: t("bulleted"), icon: List, checked: state?.bulleted ?? false, run: () => { editor?.chain().focus().toggleBulletList().run() } },
    { id: "numbered", label: t("numbered"), icon: ListOrdered, checked: state?.numbered ?? false, run: () => { editor?.chain().focus().toggleOrderedList().run() } },
  ]

  return <div className="toolbar-controls" role="group" aria-label={t("label")}>
    <Button size="icon-sm" variant="ghost" aria-label={t("undo")} title={t("undo")} disabled={!state?.undo}
      onClick={() => runHistory("undo")}><Undo2 /></Button>
    <Button size="icon-sm" variant="ghost" aria-label={t("redo")} title={t("redo")} disabled={!state?.redo}
      onClick={() => runHistory("redo")}><Redo2 /></Button>
    {/* On a phone only the buttons are hidden: their dialogs must still be able to open from the Format menu. */}
    <div className="toolbar-format">
      <span className="tool-divider" />
      {formats.map(({ id, label, icon: Icon, checked, run }) => <Button key={id} size="icon-sm" variant="ghost"
        aria-label={label} title={label} disabled={!editor} aria-pressed={checked} onClick={run}><Icon /></Button>)}
      {editor && <>
        <span className="tool-divider" />
        <ClauseLinkDialog editor={editor} draft={draft} triggerRef={linkTrigger} />
        <DependencyDialog editor={editor} draft={draft} triggerRef={dependencyTrigger} />
        <SplitClauseDialog editor={editor} trigger={splitTrigger} />
        <MergeClauseDialog editor={editor} draft={draft} trigger={mergeTrigger} />
        <span className="tool-divider" />
      </>}
    </div>
    {editor && <>
      <InsertCommands editor={editor} openClauseForm={openClauseForm} clauseLink={linkTrigger}
        variableSources={variableSources} contractReferences={contractReferences} />
      <EditorMenu className="format-menu" label={t("format")} icon={Type}
        onOpen={() => setUnavailable({
          split: splitTrigger.current?.disabled ?? true, merge: mergeTrigger.current?.disabled ?? true,
        })}
        items={[
          ...formats,
          { id: "link", label: linkText("insertTitle"), icon: Link2, separated: true, run: () => linkTrigger.current?.click() },
          { id: "dependency", label: linkText("dependency.mark"), icon: TextQuote, run: () => dependencyTrigger.current?.click() },
          { id: "split", label: splitText("title"), icon: Scissors, disabled: unavailable.split, run: () => splitTrigger.current?.click() },
          { id: "merge", label: mergeText("title"), icon: Combine, disabled: unavailable.merge, run: () => mergeTrigger.current?.click() },
        ]} />
    </>}
  </div>
}
