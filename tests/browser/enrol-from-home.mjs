// SPDX-License-Identifier: AGPL-3.0-only
import { enrolFirstSession } from "./first-session.mjs"

/** An account with password access lands on Home, so it enrols from the reminder there. */
export async function enrolFromHome(page, account) {
  const [recoveryCode] = await Promise.all([
    enrolFirstSession(page, account),
    page.waitForURL(account.origin + "/workspace")
      .then(() => page.getByRole("link", { name: "Set up two-factor authentication", exact: true }).click()),
  ])
  return recoveryCode
}
