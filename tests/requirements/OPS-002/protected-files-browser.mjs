// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createProject } from "../../../src/server/projects.ts"
import { openAccountMenu } from "../../browser/account-menu.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const foreignOrigin = "https://unrelated.example.test"
const credentials = { email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }
const contractText = "Synthetic confidential indemnity cap 7319"
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const authPool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL })
const browser = await chromium.launch()

async function checkDeniedDownload(api, url) {
  const denied = await api.get(url, { maxRedirects: 0 })
  assert([302, 303, 307].includes(denied.status()))
  assert.match(new URL(denied.headers().location, origin).pathname, /^\/sign-in(?:\/second-factor)?$/)
  assert.equal(denied.headers()["content-disposition"], undefined)
}

const sessionToken = async context => {
  const cookie = (await context.cookies()).find(item => item.name.endsWith("session_token"))
  return decodeURIComponent(cookie.value).split(".")[0]
}

try {
  const unconfirmed = await browser.newContext()
  const crossOrigin = await unconfirmed.request.post(origin + "/api/auth/sign-in/email", {
    headers: { origin: foreignOrigin }, data: credentials,
  })
  assert.equal(crossOrigin.status(), 403)
  assert.equal((await unconfirmed.cookies()).length, 0)

  const firstFactor = await unconfirmed.request.post(origin + "/api/auth/sign-in/email", { headers: { origin }, data: credentials })
  assert.equal(firstFactor.status(), 200)
  assert((await unconfirmed.cookies()).some(cookie => cookie.name.endsWith("session_token")))

  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  owner.setDefaultTimeout(7500)
  const recoveryCode = await enrolFirstSession(owner, { origin, ...credentials })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic protected file project"))
  assert(await createContract(pool, scope, contractText))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "File access fixture" })
  assert(snapshot)
  const contract = `${organisation}/projects/${scope.projectId}/contracts/${scope.contractId}`
  const url = `${contract}/versions/${snapshot.id}/print/word`
  const allowed = await owner.request.head(url)
  assert.equal(allowed.status(), 200)
  assert.equal(allowed.headers()["cache-control"], "private, no-store")
  assert.match(allowed.headers()["content-disposition"], /attachment/)
  await checkDeniedDownload(unconfirmed.request, url)

  // Capture a genuine owner change, then replay it from another site and from this one.
  let captured
  await owner.route(organisation, async route => {
    const request = route.request()
    if (request.method() !== "POST" || captured) return route.continue()
    captured = { headers: await request.allHeaders(), body: request.postDataBuffer() }
    await route.abort()
  })
  await owner.goto(organisation)
  await owner.getByRole("checkbox", { name: "Keep this organisation isolated" }).uncheck()
  await owner.getByRole("button", { name: "Save isolation setting", exact: true }).click()
  for (let wait = 0; !captured && wait < 50; wait++) await new Promise(resolve => setTimeout(resolve, 100))
  await owner.unroute(organisation)
  assert(captured?.headers["next-action"])
  const forwarded = Object.fromEntries(Object.entries(captured.headers)
    .filter(([name]) => !name.startsWith(":") && !["cookie", "host", "origin", "referer", "content-length"].includes(name)))
  const replay = from => ownerContext.request.post(organisation, {
    headers: { ...forwarded, origin: from }, data: captured.body, maxRedirects: 0,
  })
  const foreignChange = await replay(foreignOrigin)
  assert.equal(foreignChange.status(), 500)
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: true, version: 1 })
  const foreignText = await ownerContext.request.post(contract, {
    headers: { origin: foreignOrigin, "next-action": captured.headers["next-action"], "content-type": "text/plain;charset=UTF-8" },
    data: JSON.stringify([contractText]), maxRedirects: 0,
  })
  assert.equal(foreignText.status(), 500)
  const sameOriginChange = await replay(origin)
  assert.equal(sameOriginChange.status(), 200)
  assert.deepEqual(await readOrganisationIsolation(pool, scope), { isolated: false, version: 2 })
  await owner.goto(contract)
  await owner.getByRole("heading", { name: contractText }).first().waitFor()

  // Five wrong codes cancel a password-only challenge. Later requests carry no challenge and are throttled.
  const challenged = await browser.newContext()
  const challenge = await challenged.request.post(origin + "/api/auth/sign-in/email", { headers: { origin }, data: credentials })
  assert.equal(challenge.status(), 200)
  assert.equal((await challenge.json()).twoFactorRedirect, true)
  let throttled
  let checkedCodes = 0
  for (let attempt = 1; attempt <= 19 && !throttled; attempt++) {
    const wrong = await challenged.request.post(origin + "/api/auth/two-factor/verify-totp", {
      headers: { origin }, data: { code: "000000" },
    })
    if (wrong.status() === 429) throttled = { attempt, headers: wrong.headers() }
    else {
      assert.notEqual(wrong.status(), 200)
      if ((await wrong.json()).code === "INVALID_CODE") checkedCodes++
    }
  }
  assert.equal(checkedCodes, 5, "a challenge allows five authenticator codes")
  assert(throttled && throttled.attempt > 12, "the server throttles requests after the allowed attempts")
  assert.equal(throttled.headers["cache-control"], "private, no-store")
  assert.match(throttled.headers["retry-after"], /^[1-9]\d*$/)
  assert(!(await challenged.cookies()).some(cookie => cookie.name.endsWith("session_token")))
  await checkDeniedDownload(challenged.request, url)

  const existingSession = await ownerContext.storageState()
  await owner.goto(origin + "/workspace")
  await openAccountMenu(owner)
  await owner.getByRole("button", { name: "Sign out", exact: true }).click()
  await owner.waitForURL("**/sign-in")
  const signedOutSession = await browser.newContext({ storageState: existingSession })
  await checkDeniedDownload(signedOutSession.request, url)

  // A confirmed session that expires in the authentication store loses access on its next request.
  const returning = await (await browser.newContext()).newPage()
  returning.setDefaultTimeout(7500)
  await returning.goto(origin + "/sign-in")
  await returning.getByLabel("Email", { exact: true }).fill(credentials.email)
  await returning.getByLabel("Password", { exact: true }).fill(credentials.password)
  await returning.getByRole("button", { name: "Sign in", exact: true }).click()
  await returning.getByLabel("Authenticator code", { exact: true }).waitFor()
  await returning.getByRole("button", { name: "Use a recovery code", exact: true }).click()
  await returning.getByLabel("Recovery code", { exact: true }).fill(recoveryCode)
  await returning.getByRole("button", { name: "Verify", exact: true }).click()
  await returning.waitForURL("**/workspace")
  assert.equal((await returning.request.head(url)).status(), 200)
  const expired = await authPool.query(`UPDATE crossclause_auth."session" SET "expiresAt" = now() - interval '1 second'
    WHERE token = $1`, [await sessionToken(returning.context())])
  assert.equal(expired.rowCount, 1)
  await checkDeniedDownload(returning.request, url)

  const diagnostics = await readFile(process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG, "utf8")
  assert.match(diagnostics, /does not match `origin` header/)
  assert(!diagnostics.includes(contractText), "server diagnostics contain no contract text")
} finally {
  await Promise.all([browser.close(), pool.end(), authPool.end()])
}
