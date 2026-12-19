// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"

const run = promisify(execFile)

test("OPS-001 starts the default deployment and recovers its saved revision from a pre-upgrade backup with PDF exports", async t => {
  let output
  try {
    output = await run("bash", ["scripts/test-compose.sh", "--pdf"], { timeout: 330_000, maxBuffer: 1024 * 1024 })
  } catch (error) {
    throw new Error([error.message, error.stdout].filter(Boolean).join("\n"))
  }
  assert.match(output.stdout, /^OPS-004 backed up the paused installation with its configured web binding and source image identifiers\.$/m)
  assert.match(output.stdout, /^OPS-004 the recovered Compose services matched the recorded source image identifiers\.$/m)
  assert.match(output.stdout, /^OPS-004 the recovered renderer served both saved-revision PDF views and denied them to an unrelated owner\.$/m)
  const elapsed = output.stdout.match(/^OPS-004 staging the database took \d+s\. The recovery workspace reopened the fixed revision and preserved access boundaries in \d+s\.$/m)
  assert(elapsed, "The recovery walkthrough must report both elapsed recovery times")
  t.diagnostic(elapsed[0])
})
