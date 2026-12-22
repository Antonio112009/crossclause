// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const { CROSSCLAUSE_URL: origin, CROSSCLAUSE_FIXTURE_PASSWORD: password, CROSSCLAUSE_FIXTURE_ACTOR_ID: actorId,
  CROSSCLAUSE_FIXTURE_APP_DATABASE_URL: db, CROSSCLAUSE_FIXTURE_SERVER_LOG: log } = process.env
const email = "owner@example.test"
const title = "Confidential synthetic supply agreement"
const adminConnection = new URL(db)
assert.equal(adminConnection.hostname, "127.0.0.1")
adminConnection.username = "postgres"
adminConnection.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminConnection.href })
const pool = new Pool({ connectionString: db })
const browser = await chromium.launch()

async function failures() {
  return (await readFile(log, "utf8")).split("\n").filter(line => line.startsWith('{"time"')).map(line => JSON.parse(line))
}

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email, password })
  const [organisation] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: organisation.id }
  const projectId = randomUUID()
  await createProject(pool, scope, projectId, "Synthetic diagnostics project")
  await createContract(pool, { ...scope, projectId, contractId: randomUUID() }, title)
  const workspace = origin + "/workspace/" + organisation.id
  const project = workspace + "/projects/" + projectId
  assert((await (await page.request.get(project)).text()).includes(title))

  // Expected refusals are not failures.
  const visitor = await (await browser.newContext()).request
  const refused = await visitor.post(origin + "/api/auth/sign-in/email", {
    headers: { origin }, data: { email, password: "Incorrect-fixture-password-42" },
  })
  assert.equal(refused.status(), 401)
  assert.equal((await page.request.get(`${workspace}/projects/${randomUUID()}`)).status(), 404)
  assert.equal((await visitor.get(origin + "/api/ready")).status(), 204)
  assert.deepEqual(await failures(), [])

  await admin.query("ALTER TABLE crossclause.project RENAME TO project_missing")
  await page.request.get(project)
  assert.equal((await visitor.get(origin + "/api/ready")).status(), 503)
  const missing = await failures()
  for (const area of ["database", "readiness"]) {
    const record = missing.find(item => item.area === area)
    assert(record, area + " failure is recorded")
    assert.equal(record.code, "42P01")
    assert.equal(record.object, "crossclause.project")
    assert.equal(record.type, "DatabaseError")
    assert(record.location.length > 0, area + " failure has a code location")
  }
  const count = missing.length
  for (let attempt = 0; attempt < 3; attempt++) await visitor.get(origin + "/api/ready")
  assert.equal((await failures()).length, count, "an identical failure is recorded once a minute")
  await admin.query("ALTER TABLE crossclause.project_missing RENAME TO project")

  await admin.query('ALTER TABLE crossclause_auth."user" RENAME TO user_missing')
  const failedSignIn = await visitor.post(origin + "/api/auth/sign-in/email", { headers: { origin }, data: { email, password } })
  assert(failedSignIn.status() >= 500)
  assert((await failures()).some(item => item.area === "authentication" && item.code === "42P01"))
  await admin.query('ALTER TABLE crossclause_auth.user_missing RENAME TO "user"')

  const output = await readFile(log, "utf8")
  for (const value of [title, email, password, actorId, projectId]) assert(!output.includes(value), "the log contains no private value")
} finally {
  await Promise.all([browser.close(), admin.end(), pool.end()])
}
