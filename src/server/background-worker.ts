// SPDX-License-Identifier: AGPL-3.0-only
import { Pool } from "pg"
import { processSchedule } from "./agent-schedule.ts"
import { processBackgroundStep } from "./background-task.ts"
import { authSettings } from "./config.ts"
import { reportFailure } from "./diagnostics.ts"
import { processPlaybookAutomation } from "./playbook-automation.ts"
import { processPlaybookWatch } from "./playbook-watch.ts"

// One step at a time per long-lived Node server. Competing instances take
// separate tickets. Never depend on a page request or an open browser.
export function startBackgroundWorker() {
  const settings = authSettings()
  const pool = new Pool({ connectionString: settings.applicationDatabaseUrl, max: 2, connectionTimeoutMillis: 5000 })
  pool.on("error", error => reportFailure("database", error))
  async function poll() {
    let delay = 1500
    try {
      if (await processSchedule(pool, settings.secret)) delay = 400
    } catch (error) {
      reportFailure("database", error)
    }
    try {
      if (await processPlaybookWatch(pool, settings.secret)) delay = 400
    } catch (error) {
      reportFailure("database", error)
    }
    try {
      if (await processPlaybookAutomation(pool, settings.secret)) delay = 400
    } catch (error) {
      reportFailure("database", error)
    }
    try {
      if (await processBackgroundStep(pool, settings.secret)) delay = 400
    } catch (error) {
      reportFailure("database", error)
      delay = 10_000
    }
    setTimeout(poll, delay).unref()
  }
  setTimeout(poll, 1000).unref()
}
