// SPDX-License-Identifier: AGPL-3.0-only
import { isDeepStrictEqual } from "node:util"

const inputs = { mouse: "click", touch: "tap" }

// Focus and initial loading can refresh these while chat is open. Match
// complete arguments so any extra field, including draft text, fails closed.
export function isEditorRefresh(request, { organisationId, projectId, contractId, actorId }, revision) {
  if (!request.headers()["next-action"]) return false
  try {
    const args = request.postDataJSON()
    return isDeepStrictEqual(args, [{ organisationId, projectId, contractId }, actorId, { action: "read" }]) ||
      isDeepStrictEqual(args, [organisationId, projectId, contractId, actorId, { action: "impact", revision }])
  } catch {
    return false
  }
}

export const panelTab = (page, name) => page.locator(".inspector").getByRole("tab", { name: new RegExp(`^${name}(,|$)`) })
export const openPanelTab = (page, name, input = "mouse") => panelTab(page, name)[inputs[input]]()

export const insertMenu = page => page.locator(".editor-bar .insert-menu > button")
export async function chooseInsert(page, name, input = "mouse") {
  await insertMenu(page)[inputs[input]]()
  await page.getByRole("menuitem", { name, exact: true })[inputs[input]]()
  await page.getByRole("dialog").waitFor()
}
export const chooseInsertCommands = (page, input) => chooseInsert(page, "All commands ( / )", input)

export async function chooseFile(page, name) {
  await page.getByRole("button", { name: "File", exact: true }).click()
  await page.getByRole("menuitem", { name, exact: true }).click()
}
