// SPDX-License-Identifier: AGPL-3.0-only
export function projectFoldersHref(projectHref: string, folderId?: string) {
  const view = projectHref + "/folders"
  return folderId ? view + "?" + new URLSearchParams({ folder: folderId }) : view
}
