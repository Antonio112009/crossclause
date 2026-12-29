// SPDX-License-Identifier: AGPL-3.0-only
const inputs = { mouse: "click", touch: "tap" }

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
