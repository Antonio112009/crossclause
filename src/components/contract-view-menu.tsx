// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, type Ref, type RefObject } from "react"
import { Menu } from "@base-ui/react/menu"
import { Check, ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"
import type { DraftParticipant } from "@/lib/draft-save"
import { Button } from "@/components/ui/button"

const views = ["write", "read", "structure", "map"] as const
export type ContractView = typeof views[number]

export function ContractViewMenu({ view, canWrite, ready, darkSheet, changeView, changeSheet, container, outline, inspector, theme, compact, trigger }: {
  view: ContractView
  canWrite: boolean
  ready: boolean
  darkSheet: boolean
  changeView: (view: ContractView) => void
  changeSheet: (dark: boolean) => void
  container: RefObject<HTMLDivElement | null>
  outline: { open: boolean; toggle: () => void }
  inspector: { open: boolean; toggle: () => void }
  theme: { dark: boolean; toggle: () => void }
  trigger: Ref<HTMLButtonElement>
  compact?: {
    revision: number; versionsHref: string; clause?: string; questions?: string; openQuestions: () => void
    colleagues: DraftParticipant[]; showCursors: boolean; changeCursors: (value: boolean) => void
  }
}) {
  const t = useTranslations("editorView")
  const status = useTranslations("editorStatus")
  const focusMoves = useRef(false)
  return <Menu.Root modal={false} onOpenChange={open => { if (open) focusMoves.current = false }}>
    <Menu.Trigger ref={trigger} render={<Button className="contract-view-trigger" size="sm" variant="outline" />} disabled={!ready}>
      <span>{t("current", { view: t(view) })}</span><ChevronDown data-icon="inline-end" aria-hidden="true" />
    </Menu.Trigger>
    <Menu.Portal container={container}>
      <Menu.Positioner align="start" sideOffset={5}>
        <Menu.Popup className="contract-view-menu" finalFocus={() => !focusMoves.current}
          onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
          <Menu.RadioGroup value={view} onValueChange={(next: ContractView) => {
            focusMoves.current = next === "write"
            changeView(next)
          }} aria-label={t("documentView")}>
            {views.filter(mode => canWrite || mode !== "write").map(mode =>
              <Menu.RadioItem key={mode} value={mode} closeOnClick>
                {t(mode)}<Menu.RadioItemIndicator><Check size={14} aria-hidden="true" /></Menu.RadioItemIndicator>
              </Menu.RadioItem>)}
          </Menu.RadioGroup>
          <Menu.Separator />
          <Menu.Group>
            <Menu.CheckboxItem checked={darkSheet} onCheckedChange={changeSheet} disabled={view === "structure" || view === "map"} closeOnClick>
              {t("darkSheet")}<Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
            </Menu.CheckboxItem>
            <Menu.CheckboxItem checked={outline.open} onCheckedChange={outline.toggle} disabled={view === "map"} closeOnClick>
              {status("outline")}<Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
            </Menu.CheckboxItem>
            <Menu.CheckboxItem checked={inspector.open} onCheckedChange={inspector.toggle} disabled={view === "map"} closeOnClick>
              {status("inspector")}<Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
            </Menu.CheckboxItem>
            <Menu.CheckboxItem className="view-phone" checked={theme.dark} onCheckedChange={theme.toggle} closeOnClick>
              {t("darkTheme")}<Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
            </Menu.CheckboxItem>
          </Menu.Group>
          {compact && <Menu.Group className="view-compact-status">
            <Menu.Separator />
            <Menu.LinkItem className="view-revision" href={compact.versionsHref}>
              {status("revision", { number: compact.revision })}
            </Menu.LinkItem>
            {compact.clause && <Menu.GroupLabel className="view-label">{compact.clause}</Menu.GroupLabel>}
            {compact.questions && <Menu.Item disabled={view === "map"} onClick={() => { focusMoves.current = true; compact.openQuestions() }}>{compact.questions}</Menu.Item>}
            {compact.colleagues.length > 0 && <>
              <Menu.GroupLabel className="view-label">{status("connected")}</Menu.GroupLabel>
              <ul className="view-colleagues" aria-label={status("connected")}>
                {compact.colleagues.map(person => <li key={person.id}>{person.name} · {status(person.mode)}</li>)}
              </ul>
              <Menu.CheckboxItem checked={compact.showCursors} onCheckedChange={compact.changeCursors} closeOnClick>
                {status("cursors")}<Menu.CheckboxItemIndicator><Check size={14} aria-hidden="true" /></Menu.CheckboxItemIndicator>
              </Menu.CheckboxItem>
            </>}
          </Menu.Group>}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>
}
