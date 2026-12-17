// SPDX-License-Identifier: AGPL-3.0-only
import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)

export async function runBrowserFixture(scenario, env = process.env) {
  try {
    await run("bash", ["scripts/test-browser.sh", scenario], { env, timeout: 108_000, maxBuffer: 1024 * 1024 })
  } catch (error) {
    throw new Error([error.message, error.stdout].filter(Boolean).join("\n"))
  }
}
