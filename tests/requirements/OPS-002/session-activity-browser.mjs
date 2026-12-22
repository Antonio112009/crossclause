// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const authPool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL })
const hour = 60 * 60 * 1000

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = {
    organisationId: page.url().split("/").at(-1), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  await createProject(pool, scope, scope.projectId, "Session activity project")
  assert(await createContract(pool, scope, "Synthetic session agreement"))
  const contract = `${page.url()}/projects/${scope.projectId}/contracts/${scope.contractId}`

  const sessionCookie = async () =>
    (await page.context().cookies(origin)).find(item => item.name.endsWith("session_token"))
  const token = decodeURIComponent((await sessionCookie()).value).split(".")[0]
  const stored = async () => (await authPool.query(
    `SELECT "expiresAt", "factorVerified" FROM crossclause_auth."session" WHERE token = $1`, [token])).rows[0]

  await authPool.query(`UPDATE crossclause_auth."session" SET "expiresAt" = now() + interval '1 hour' WHERE token = $1`, [token])
  const nearEnd = await stored()
  const oldCookie = await sessionCookie()

  // The open draft checks its session in the background throughout this wait.
  await page.goto(contract)
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.waitForTimeout(5000)
  assert.deepEqual(await stored(), nearEnd)
  assert.equal((await sessionCookie()).expires, oldCookie.expires)

  const renewed = page.waitForResponse(origin + "/api/session")
  await page.keyboard.press("Shift")
  const response = await renewed
  assert.equal(response.status(), 204)
  assert.match(response.headers()["cache-control"], /no-store/)
  const extended = await stored()
  assert(extended.expiresAt - Date.now() > 7.9 * hour, "the stored session has a new eight-hour period")
  assert.equal(extended.factorVerified, true)
  const cookie = await sessionCookie()
  assert(cookie.expires > oldCookie.expires, "the browser keeps the cookie for the new period")
  assert.equal(cookie.httpOnly, true)

  // Immediate repeats leave the recently renewed session unchanged.
  const renew = headers => page.context().request.post(origin + "/api/session", { headers })
  assert.equal((await renew({ origin })).status(), 204)
  assert.deepEqual(await stored(), extended)
  assert.equal((await renew({ origin: "https://other.example" })).status(), 403)
  assert.equal((await renew({})).status(), 403)

  await authPool.query(`UPDATE crossclause_auth."session" SET "expiresAt" = now() - interval '1 second' WHERE token = $1`, [token])
  const ended = await renew({ origin })
  assert.equal(ended.status(), 401)
  assert.equal(await stored(), undefined)
} finally {
  await Promise.all([browser.close(), pool.end(), authPool.end()])
}
