// SPDX-License-Identifier: AGPL-3.0-only

/** Open the account menu on Home. Its button carries the person's name in either interface language. */
export async function openAccountMenu(page) {
  await page.locator(".home-account > button").click()
  await page.locator(".home-account .home-popover").waitFor()
}

export async function chooseLanguage(page, locale) {
  await openAccountMenu(page)
  const menu = page.locator(".home-account .home-popover")
  await menu.locator("select[name=locale]").selectOption(locale)
  await menu.locator("button[type=submit]").click()
}
