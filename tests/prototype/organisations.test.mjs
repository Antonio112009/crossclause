// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { withOrganisationRead } from "../../src/server/organisations.ts"

test("ORG-004 rollback failure evicts the pooled connection and retains the original error", async () => {
  const calls = []
  const primary = Error("Read failed")
  const pool = { connect: async () => ({
    async query(sql) {
      calls.push(sql)
      if (sql === "ROLLBACK") throw Error("Connection failed")
    },
    release(destroy) { calls.push(destroy) },
  }) }
  const scope = {
    organisationId: "20000000-0000-4000-8000-000000000001",
    actorId: "10000000-0000-4000-8000-000000000001",
  }
  await assert.rejects(withOrganisationRead(pool, scope, async () => { throw primary }), error => error === primary)
  assert.equal(calls[0], "BEGIN READ ONLY")
  assert.deepEqual(calls.slice(-2), ["ROLLBACK", true])
})
