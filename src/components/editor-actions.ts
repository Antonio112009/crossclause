// SPDX-License-Identifier: AGPL-3.0-only
import {
  BookOpenCheck, CircleHelp, ClipboardList, Columns2, FileSearch, Files, FlaskConical, GitPullRequest,
  History, Layers, ListChecks, MessageSquare, MessagesSquare, Network, NotebookPen, Printer, Search,
} from "lucide-react"
import type { ChatAction } from "./chat-tools"
import type { StoredDraft } from "@/lib/draft-save"

type Panel = "chat" | "questions" | "checks"
type CheckTool = "tests" | "scenarios" | "experience"
type Context = {
  stored: StoredDraft
  unsaved: boolean
  notesHref?: string
  canChat: boolean
  openPanel: (panel: Panel) => void
  openDialog: (tool: CheckTool) => void
  preview?: () => void
  map: () => void
  compare?: () => void
  overview: () => void
  t: (key: string) => string
}

// The overview and the composer use the same capabilities as the editor.
// Full-page destinations leave the private thread and unsaved message in this tab.
export function editorActions({ stored, unsaved, notesHref, canChat, openPanel, openDialog,
  preview, map, compare, overview, t }: Context): ChatAction[] {
  const actions: ChatAction[] = []
  function add(id: string, icon: ChatAction["icon"], keywords: string, run: ChatAction["run"],
    group = "reviewGroup", disabled = false) {
    actions.push({ id, group: t(group), icon, keywords, label: t(id), description: t(id + "Help"),
      disabled, hint: disabled ? t("unsaved") : undefined, run })
  }
  function page(id: string, icon: ChatAction["icon"], keywords: string, href?: string) {
    if (!href) return
    add(id, icon, keywords, () => window.open(href, "_blank", "noopener,noreferrer"), "pages", unsaved)
  }
  add("overview", ClipboardList, "summary overview решения обзор сводка", overview)
  if (canChat) add("chat", MessageSquare, "chat чат", () => openPanel("chat"))
  add("map", Network, "links dependencies связи карта зависимости", map)
  if (compare) add("compare", Columns2, "alternatives impact optimise wording варианты последствия формулировки", compare)
  add("checks", ListChecks, "check integrity structural risks проверка риски ошибки", () => openPanel("checks"))
  if (stored.draftingGuidance) add("questions", CircleHelp, "questions decisions вопросы решения", () => openPanel("questions"))
  if (stored.contractTests) add("tests", FlaskConical, "contract tests facts memory тесты факты память", () => openDialog("tests"))
  if (stored.loadScenarioBasis) add("scenarios", Layers, "scenarios regression what if сценарии регрессия что если", () => openDialog("scenarios"))
  if (stored.manageExperience) add("experience", BookOpenCheck, "company experience playbook опыт компании", () => openDialog("experience"))
  if (preview) add("preview", Printer, "pdf print preview печать предпросмотр", preview)
  page("negotiation", MessagesSquare, "negotiation assistant red lines переговоры уступки", stored.negotiationHref)
  page("deal", FileSearch, "deal consistency resolution договорённости сделка", stored.dealHref)
  page("changes", History, "changes version history revisions изменения версии история", stored.versionsHref)
  page("notes", NotebookPen, "notes comments заметки обсуждения комментарии", notesHref)
  page("proposals", GitPullRequest, "proposals redline правки предложения", stored.proposalsHref)
  page("search", Search, "project search поиск проект", stored.projectSearchHref)
  page("rationale", Files, "rationale reasons обоснования причины", stored.rationaleHref)
  return actions
}
