// SPDX-License-Identifier: AGPL-3.0-only
export const menuCookie = "crossclause-menu"
/** The editor needs more room, so its menu keeps a choice of its own. */
export const editorMenuCookie = "crossclause-editor-menu"

export type MenuSection = {
  href: string
  label: string
  exact?: boolean
  also?: string[]
}

export type MenuGroup = { title?: string; sections: MenuSection[] }
export type WorkspaceMenuContent = { label: string; back: { href: string; label: string }; groups: MenuGroup[] }
