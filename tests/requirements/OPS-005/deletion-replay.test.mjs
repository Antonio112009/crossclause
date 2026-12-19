// SPDX-License-Identifier: AGPL-3.0-only
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)

test("OPS-005 replays integrity-run, discussion and project deletions on an isolated older volume", async () => {
  try {
    await run("bash", ["scripts/test-retention-replay.sh"], { timeout: 108_000, maxBuffer: 1024 * 1024 })
  } catch (error) {
    throw new Error([error.message, error.stdout].filter(Boolean).join("\n"))
  }
})
