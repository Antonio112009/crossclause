// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { cancelIntegrityRun, enqueueIntegrityRun, integrityCheck, listIntegrityRuns, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

function afterDraftRead(scope, action) {
  return {
    query: pool.query.bind(pool),
    async connect() {
      const client = await pool.connect()
      return {
        release: client.release.bind(client),
        async query(sql, values) {
          const response = await client.query(sql, values)
          if (sql.includes('r.draft, r.created_at AS "savedAt"') && values?.[2] === scope.contractId && values?.[5] === scope.actorId) {
            assert.equal(response.rowCount, 1)
            await action()
          }
          return response
        },
      }
    },
  }
}

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const ownerScope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: new URL(owner.url()).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, ownerScope, ownerScope.projectId, "Worker access fixture"))
  const project = owner.url() + "/projects/" + ownerScope.projectId
  assert(await createContract(pool, ownerScope, "Worker access agreement"))
  const saved = await nameContractSnapshot(pool, ownerScope, { id: randomUUID(), revision: 1, name: "Worker access snapshot" })
  assert(saved)
  const snapshotId = saved.id
  const report = `${project}/contracts/${ownerScope.contractId}/checks?snapshot=${snapshotId}`

  const cancelled = randomUUID()
  assert(await enqueueIntegrityRun(pool, ownerScope, snapshotId, cancelled, integrityCheck.clauses))
  assert(await processIntegrityRun(afterDraftRead(ownerScope, async () => {
    assert(await cancelIntegrityRun(pool, ownerScope, snapshotId, cancelled))
  })))

  const colleague = { email: "worker-editor@example.test", name: "Worker fixture editor", role: "editor", password }
  await owner.goto(project + "/people")
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const grant = (await listProjectAccess(pool, ownerScope)).find(person => person.email === colleague.email)
  assert(grant)
  const editorScope = { ...ownerScope, actorId: grant.id }
  const late = randomUUID()
  const early = randomUUID()
  assert(await enqueueIntegrityRun(pool, editorScope, snapshotId, late, integrityCheck.clauses))
  assert(await enqueueIntegrityRun(pool, editorScope, snapshotId, early, integrityCheck.clauses))
  assert(await processIntegrityRun(afterDraftRead(editorScope, async () => {
    assert(await revokeProjectAccess(pool, ownerScope, grant.id, grant.grantVersion))
  })))
  assert(await processIntegrityRun(pool))
  assert.equal(await processIntegrityRun(pool), false)
  const history = await listIntegrityRuns(pool, ownerScope, snapshotId)
  assert.equal(history.length, 3)
  for (const id of [cancelled, late, early]) {
    const run = history.find(item => item.id === id)
    assert.deepEqual([run.status, run.result, run.parametersVersion, run.retryable], ["cancelled", null, 1, false])
  }
  assert.equal((await editor.request.get(report)).status(), 404)

  // Simulate a saved contract whose original starter has since left the bundle.
  const legacy = { ...ownerScope, contractId: randomUUID() }
  await withOrganisationWrite(pool, legacy, async client => {
    const keys = [legacy.organisationId, legacy.projectId, legacy.contractId, legacy.actorId]
    await client.query(`INSERT INTO crossclause.contract (organisation_id, project_id, contract_id, created_by, title,
      starter_template_id, starter_template_version) VALUES ($1, $2, $3, $4, 'Earlier starter agreement', 'removed-starter', 1)`, keys)
    await client.query(`INSERT INTO crossclause.contract_revision (organisation_id, project_id, contract_id, created_by, revision, request_id, draft)
      SELECT $1, $2, $3, $4, revision, $3, draft FROM crossclause.contract_revision
      WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $5, 1)`, [...keys, ownerScope.contractId])
  })
  assert.equal((await readContract(pool, legacy, 1)).starterId, "removed-starter")
  const earlier = await nameContractSnapshot(pool, legacy, { id: randomUUID(), revision: 1, name: "Earlier starter snapshot" })
  assert(earlier)
  const unavailable = randomUUID()
  assert(await enqueueIntegrityRun(pool, legacy, earlier.id, unavailable, integrityCheck.clauses | integrityCheck.starter))
  assert(await processIntegrityRun(pool))
  await owner.goto(`${project}/contracts/${legacy.contractId}/checks?snapshot=${earlier.id}`)
  const result = owner.locator(`#check-run-${unavailable}`)
  await result.getByText("Missing data · Saved starter version unavailable", { exact: true }).waitFor()
  await result.getByRole("definition").getByText("Completed", { exact: true }).waitFor()
  await result.getByText(/Parameter version 1/).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
