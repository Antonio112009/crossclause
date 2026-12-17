// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const credentials = { email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

async function checkDeniedDownload(api, url) {
  const denied = await api.get(url, { maxRedirects: 0 })
  assert([302, 303, 307].includes(denied.status()))
  assert.match(new URL(denied.headers().location, origin).pathname, /^\/sign-in(?:\/second-factor)?$/)
  assert.equal(denied.headers()["content-disposition"], undefined)
}

try {
  const unconfirmed = await browser.newContext()
  const crossOrigin = await unconfirmed.request.post(origin + "/api/auth/sign-in/email", {
    headers: { origin: "https://unrelated.example.test" }, data: credentials,
  })
  assert.equal(crossOrigin.status(), 403)
  assert.equal((await unconfirmed.cookies()).length, 0)

  const firstFactor = await unconfirmed.request.post(origin + "/api/auth/sign-in/email", { headers: { origin }, data: credentials })
  assert.equal(firstFactor.status(), 200)
  assert((await unconfirmed.cookies()).some(cookie => cookie.name.endsWith("session_token")))

  const ownerContext = await browser.newContext()
  const owner = await ownerContext.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, ...credentials })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = { organisationId: new URL(organisation).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic protected file project"))
  assert(await createContract(pool, scope, "Synthetic protected document"))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "File access fixture" })
  assert(snapshot)
  const url = `${organisation}/projects/${scope.projectId}/contracts/${scope.contractId}/versions/${snapshot.id}/print/word`
  const allowed = await owner.request.head(url)
  assert.equal(allowed.status(), 200)
  assert.equal(allowed.headers()["cache-control"], "private, no-store")
  assert.match(allowed.headers()["content-disposition"], /attachment/)
  await checkDeniedDownload(unconfirmed.request, url)

  const existingSession = await ownerContext.storageState()
  await owner.goto(origin + "/workspace")
  await owner.getByRole("button", { name: "Sign out", exact: true }).click()
  await owner.waitForURL("**/sign-in")
  const signedOutSession = await browser.newContext({ storageState: existingSession })
  await checkDeniedDownload(signedOutSession.request, url)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
