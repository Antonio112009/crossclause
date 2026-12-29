// SPDX-License-Identifier: AGPL-3.0-only
import { setTimeout as wait } from "node:timers/promises"
import { Pool } from "pg"
import { databaseSetting } from "../src/server/config.ts"
import { reportFailure } from "../src/server/diagnostics.ts"
import { processIntegrityRun } from "../src/server/integrity-runs.ts"

const stop = new AbortController()
process.once("SIGINT", () => stop.abort())
process.once("SIGTERM", () => stop.abort())

const pool = new Pool({
  connectionString: databaseSetting("CROSSCLAUSE_DATABASE_URL"),
  connectionTimeoutMillis: 5000,
  statement_timeout: 30_000,
  max: 2,
})
pool.on("error", () => console.error("Integrity worker lost an idle database connection"))

try {
  while (!stop.signal.aborted) {
    let delay = 1000
    try {
      if (await processIntegrityRun(pool)) continue
    } catch (error) {
      reportFailure("integrity-check", error)
      console.error("Integrity worker could not process a run. An interrupted claim can be retried after its lease expires.")
      delay = 5000
    }
    await wait(delay, undefined, { signal: stop.signal }).catch(() => undefined)
  }
} finally {
  await pool.end()
}
