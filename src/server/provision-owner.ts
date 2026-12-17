// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { hashPassword } from "better-auth/crypto"
import type { Pool } from "pg"
import { accountEmail, accountName, accountPassword } from "./credentials.ts"

export type FirstOwner = { email: string; name: string; organisation: string; password: string }

export class OwnerAlreadyProvisioned extends Error {}

export async function provisionFirstOwner(pool: Pick<Pool, "connect">, input: FirstOwner) {
  const email = accountEmail(input.email)
  const name = accountName(input.name)
  const organisation = input.organisation.trim()
  const { password } = input
  if (!email || !name || !organisation || organisation.length > 200 || !accountPassword(password)) {
    throw Error("Provide an email, owner name, organisation name and a 10–128 character password with uppercase, lowercase, a digit and a symbol")
  }

  const passwordHash = await hashPassword(password)
  const actorId = randomUUID()
  const organisationId = randomUUID()
  const client = await pool.connect()
  let destroy = false
  try {
    await client.query("BEGIN")
    const claim = await client.query(`
      INSERT INTO crossclause.owner_bootstrap (singleton) VALUES (true)
      ON CONFLICT DO NOTHING RETURNING singleton
    `)
    if (claim.rowCount !== 1) throw new OwnerAlreadyProvisioned("The first owner already exists")

    await client.query(`
      INSERT INTO crossclause_auth."user" (id, name, email, "emailVerified", "twoFactorEnabled")
      VALUES ($1, $2, $3, false, false)
    `, [actorId, name, email])
    await client.query(`
      INSERT INTO crossclause_auth.account ("accountId", "providerId", "userId", password, "updatedAt")
      VALUES ($1::text, 'credential', ($1::text)::uuid, $2, now())
    `, [actorId, passwordHash])
    await client.query(`
      INSERT INTO crossclause.account (account_id, auth_user_id, display_name) VALUES ($1, $1, $2)
    `, [actorId, name])
    await client.query(`
      INSERT INTO crossclause.organisation (organisation_id, name) VALUES ($1, $2)
    `, [organisationId, organisation])
    await client.query(`
      INSERT INTO crossclause.membership (organisation_id, account_id, permission_role) VALUES ($1, $2, 'owner')
    `, [organisationId, actorId])
    await client.query("COMMIT")
    return { actorId, organisationId }
  } catch (error) {
    try { await client.query("ROLLBACK") } catch { destroy = true }
    throw error
  } finally {
    client.release(destroy)
  }
}
