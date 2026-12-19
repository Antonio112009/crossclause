// SPDX-License-Identifier: AGPL-3.0-only
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)

test("OPS-005 an operator reconciles scoped deletions, replays a removed project and publishes backup expiry", async () => {
  try {
    await run("bash", ["scripts/test-retention-purge.sh"], { timeout: 108_000, maxBuffer: 1024 * 1024 })
  } catch (error) {
    throw new Error([error.message, error.stdout].filter(Boolean).join("\n"))
  }
})
