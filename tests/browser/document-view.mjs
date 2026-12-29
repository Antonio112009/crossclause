// SPDX-License-Identifier: AGPL-3.0-only
export const viewButton = (page, mode) => page.getByRole("button", { name: mode ? "View · " + mode : /^View · / })
export const viewMenu = page => page.getByRole("menu")
export async function chooseDocumentView(page, mode, input = "mouse") {
  const trigger = viewButton(page)
  const option = viewMenu(page).getByRole("menuitemradio", { name: mode, exact: true })
  if (input === "keyboard") {
    await trigger.press("Enter")
    await option.press("Enter")
  } else if (input === "touch") {
    await trigger.tap()
    await option.tap()
  } else {
    await trigger.click()
    await option.click()
  }
  await viewMenu(page).waitFor({ state: "hidden" })
  await viewButton(page, mode).waitFor()
}
export async function toggleOutlineInView(page, expected) {
  await viewButton(page).tap()
  const option = viewMenu(page).getByRole("menuitemcheckbox", { name: "Show outline", exact: true })
  if (await option.getAttribute("aria-checked") !== String(expected)) throw Error(`The outline should be ${expected ? "shown" : "hidden"}`)
  await option.tap()
}
