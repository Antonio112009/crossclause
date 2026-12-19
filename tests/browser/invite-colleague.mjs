// SPDX-License-Identifier: AGPL-3.0-only
export async function createInvitationLink(access, { email, role }) {
  await access.getByLabel("Email address", { exact: true }).fill(email)
  await access.getByLabel("Project role").selectOption(role)
  await access.getByRole("button", { name: "Create invitation", exact: true }).click()
  return access.getByLabel("Invitation for " + email, { exact: true }).inputValue()
}

export async function registerColleague(access, page, { name, email, role, password }) {
  const invitation = await createInvitationLink(access, { email, role })
  try {
    await page.goto(invitation)
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith("page.goto: net::ERR_NETWORK_CHANGED")) throw error
    await page.goto(invitation)
  }
  await page.getByLabel("Invited email address", { exact: true }).fill(email)
  await page.getByLabel("Name", { exact: true }).fill(name)
  await page.getByLabel("New password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Create account and accept", exact: true }).click()
  await page.waitForURL("**/sign-in")
}
