// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs"
import { Pool } from "pg"
import { ConfigurationError, databaseSetting } from "../src/server/config.ts"
import { OwnerAlreadyProvisioned, provisionFirstOwner } from "../src/server/provision-owner.ts"

async function run() {
  const [email, name, organisation] = process.argv.slice(2)
  if (!email || !name || !organisation || process.argv.length !== 5 || process.stdin.isTTY) {
    throw new ConfigurationError("Usage: node scripts/provision-owner.ts EMAIL NAME ORGANISATION (password from standard input)")
  }
  const connectionString = databaseSetting("CROSSCLAUSE_MIGRATION_DATABASE_URL")
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "")
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 })
  try {
    const { organisationId } = await provisionFirstOwner(pool, { email, name, organisation, password })
    console.log("First owner created. Organisation ID:", organisationId)
  } finally {
    await pool.end()
  }
}

run().catch(error => {
  const message = error instanceof ConfigurationError || error instanceof OwnerAlreadyProvisioned
    ? error.message
    : "Could not provision the first owner. Check the migration connection and owner details."
  console.error(message)
  process.exitCode = 1
})
