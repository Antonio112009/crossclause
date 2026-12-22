// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { Pool } from "pg"
import { chromium } from "playwright"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const email = "owner@example.test"
const wrongPassword = "Incorrect-fixture-password-42"
const browser = await chromium.launch()
const authPool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL })

async function client() {
  const { request } = await browser.newContext()
  return (path, data = {}, headers = {}) =>
    request.post(origin + "/api/auth/" + path, { headers: { origin, ...headers }, data })
}

async function exhaust(send, limit) {
  let accepted = 0
  for (; accepted <= limit; accepted++) {
    const response = await send()
    if (response.status() === 429) return { accepted, response }
  }
  assert.fail(`${accepted} requests were not throttled`)
}

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  const recoveryCode = await enrolFirstSession(page, { origin, email, password })
  const outsider = await client()

  // An address without an account has its own budget, whatever its case or claimed network address.
  const unknown = "nobody@example.test"
  const guess = address => outsider("sign-in/email", { email: address, password: wrongPassword })
  const unknownResult = await exhaust(() => guess(unknown), 12)
  assert.equal(unknownResult.accepted, 12)
  assert.match(unknownResult.response.headers()["retry-after"], /^[1-9]\d*$/)
  assert.equal((await guess(" NOBODY@Example.test ")).status(), 429)
  for (const header of ["x-forwarded-for", "x-crossclause-auth-source"]) {
    const spoofed = await outsider("sign-in/email", { email: unknown, password: wrongPassword }, { [header]: "203.0.113.9" })
    assert.equal(spoofed.status(), 429, header + " must not select a new budget")
  }

  const returning = await client()
  const challenge = await returning("sign-in/email", { email, password })
  assert.equal(challenge.status(), 200, "another account still signs in")
  assert.deepEqual(await challenge.json(), { twoFactorRedirect: true })

  // Requests without a challenge cannot spend the budget of a person confirming a second factor.
  for (const path of ["two-factor/verify-totp", "two-factor/verify-backup-code"]) {
    const forged = { cookie: "better-auth.two_factor=2fa-forged-challenge.signature" }
    await exhaust(() => outsider(path, { code: "000000" }), 12)
    assert.equal((await outsider(path, { code: "000000" }, forged)).status(), 429, "a forged challenge gains no budget")
  }
  assert.equal((await returning("two-factor/verify-totp", { code: "000000" })).status(), 401)
  assert.equal((await returning("two-factor/verify-backup-code", { code: recoveryCode })).status(), 200)

  await exhaust(() => outsider("sign-out"), 120)
  assert.equal((await returning("sign-out")).status(), 200, "another account still signs out")

  // A known address is throttled exactly like an unknown one. The owner has used two attempts.
  const knownResult = await exhaust(() => guess(email.toUpperCase()), 12)
  assert.equal(knownResult.accepted, 10)
  assert.equal(await knownResult.response.text(), await unknownResult.response.text())

  const { rows } = await authPool.query('SELECT "key" FROM "crossclause_auth"."rateLimit"')
  assert(rows.length > 0)
  const { rows: [owner] } = await authPool.query('SELECT "id" FROM "crossclause_auth"."user" WHERE "email" = $1', [email])
  for (const { key } of rows) {
    assert(!key.includes("@") && !key.includes(owner.id), "stored budgets contain no account identity")
  }
} finally {
  await authPool.end()
  await browser.close()
}
