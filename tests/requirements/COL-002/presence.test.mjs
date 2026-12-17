// SPDX-License-Identifier: AGPL-3.0-only
import { execFile } from "node:child_process"
import test from "node:test"
import { promisify } from "node:util"
import "../../prototype/draft-presence.test.mjs"

const run = promisify(execFile)

test("COL-002 named editors, reconnect, visibility, revocation and exports in Chromium", async () => {
  try {
    await run("bash", ["scripts/test-browser.sh", "tests/requirements/COL-002/presence-browser.mjs"],
      { timeout: 108_000, maxBuffer: 1024 * 1024 })
  } catch (error) {
    throw new Error([error.message, error.stdout].filter(Boolean).join("\n"))
  }
})
