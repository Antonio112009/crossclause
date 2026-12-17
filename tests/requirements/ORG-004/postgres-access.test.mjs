// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)

test("ORG-004 PostgreSQL rejects absent context and revoked access in the two-company fixture", async () => {
  const { stdout } = await run("bash", ["scripts/test-postgres.sh"], { timeout: 100_000, maxBuffer: 1024 * 1024 })
  assert.match(stdout, /ORG-004 two-company scope and revocation passed\./)
})
