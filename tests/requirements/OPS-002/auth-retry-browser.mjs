// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { chromium } from "playwright"

const origin = process.env.CROSSCLAUSE_URL
const signInUrl = origin + "/api/auth/sign-in/email"
const email = "owner@example.test"
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await page.clock.install()
  await page.goto(origin + "/sign-in")
  for (let attempt = 0; attempt < 12; attempt++) {
    const incorrect = await page.request.post(signInUrl, {
      headers: { origin }, data: { email, password: "Incorrect-fixture-password-42" },
    })
    assert.equal(incorrect.status(), 401)
  }
  const signIn = page.getByRole("button", { name: "Sign in", exact: true })
  await page.getByLabel("Email", { exact: true }).fill(email)
  const password = page.getByLabel("Password", { exact: true })
  await password.fill(process.env.CROSSCLAUSE_FIXTURE_PASSWORD)
  const throttled = page.waitForResponse(response => response.url() === signInUrl)
  await signIn.click()
  const response = await throttled
  assert.equal(response.status(), 429)
  const headers = await response.allHeaders()
  assert.equal(headers["cache-control"], "private, no-store")
  assert.match(headers["retry-after"], /^[1-9]\d*$/)
  const delaySeconds = Number(headers["retry-after"])
  assert(delaySeconds <= 60)
  assert(!(await page.context().cookies()).some(cookie => cookie.name.endsWith("session_token")))
  const notice = page.locator("form").getByRole("alert").filter({ hasText: /^Too many attempts\.$/ })
  await notice.waitFor()
  await page.getByText(/^Try again in \d+ seconds?\.$/).waitFor()
  assert(await signIn.isDisabled())
  assert.equal(await page.getByLabel("Email", { exact: true }).inputValue(), email)
  assert(await password.isEditable())
  assert.equal(await password.getAttribute("type"), "password")
  await page.clock.fastForward((delaySeconds + 1) * 1000)
  await page.locator('button[type="submit"]:enabled').waitFor()
  assert.equal(await notice.count(), 0)

  await page.route(signInUrl, route => route.fulfill({ json: { twoFactorRedirect: true } }))
  await page.route(origin + "/api/auth/two-factor/verify-totp", route => route.fulfill({
    status: 429, headers: { "retry-after": "8" }, json: { message: "Too many requests" },
  }))
  await signIn.click()
  const code = page.getByLabel("Authenticator code", { exact: true })
  const verify = page.getByRole("button", { name: "Verify", exact: true })
  await code.fill("123456")
  await verify.click()
  await page.getByText(/^Try again in [1-8] seconds?\.$/).waitFor()
  assert(await verify.isDisabled())
  await page.getByRole("button", { name: "Use a recovery code", exact: true }).click()
  await page.getByLabel("Recovery code", { exact: true }).waitFor()
  assert(await verify.isEnabled())
  await page.getByRole("button", { name: "Use an authenticator code", exact: true }).click()
  await code.waitFor()
  assert(await verify.isDisabled())
  await page.clock.fastForward(9000)
  await page.locator('button[type="submit"]:enabled').waitFor()
  assert.equal(await notice.count(), 0)
} finally {
  await browser.close()
}
