// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"
import type { ContractTabScope } from "./contract-tabs.ts"

type TabView = {
  revision: number
  clause: ClauseId
  caret: number
  reading: boolean
  collapsed: boolean
  inspector: boolean
  panel: string
}

function viewKey(scope: ContractTabScope) {
  return scope.storageKey + ":view:" + scope.current.href
}

export function rememberTabView(scope: ContractTabScope, view: TabView) {
  try {
    sessionStorage.setItem(viewKey(scope), JSON.stringify(view))
  } catch {
    // Switching tabs still works with storage disabled.
  }
}

export function takeTabView(scope: ContractTabScope, clauses: readonly ClauseId[]): TabView | undefined {
  try {
    const key = viewKey(scope)
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    sessionStorage.removeItem(key)
    const view = JSON.parse(raw)
    if (view && clauses.includes(view.clause) && Number.isSafeInteger(view.revision) && view.revision > 0 &&
      Number.isSafeInteger(view.caret) && view.caret >= 0 && typeof view.panel === "string" &&
      typeof view.reading === "boolean" && typeof view.inspector === "boolean" &&
      typeof view.collapsed === "boolean") return view
  } catch {
    // An invalid position falls back to the ordinary clause location.
  }
}

export function pruneTabViews(storageKey: string, paths: readonly string[]) {
  const prefix = storageKey + ":view:"
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key?.startsWith(prefix) && !paths.includes(key.slice(prefix.length))) sessionStorage.removeItem(key)
    }
  } catch {
    // The authorised list of tabs is independent of browser storage.
  }
}
