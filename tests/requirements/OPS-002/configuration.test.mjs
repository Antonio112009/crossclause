// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { authSettings, ConfigurationError } from "../../../src/server/config.ts"
import { provisionFirstOwner } from "../../../src/server/provision-owner.ts"

const env = {
  CROSSCLAUSE_ORIGIN: "https://crossclause.example.test",
  CROSSCLAUSE_AUTH_SECRET: "synthetic-secret-length-fixture-265",
  CROSSCLAUSE_AUTH_DATABASE_URL: "postgresql://test@localhost/auth",
  CROSSCLAUSE_DATABASE_URL: "postgresql://test@localhost/application",
}

test("OPS-002 authentication requires an HTTPS origin outside loopback and a long secret", () => {
  assert.equal(authSettings(env).origin, env.CROSSCLAUSE_ORIGIN)
  assert.equal(authSettings({ ...env, CROSSCLAUSE_ORIGIN: "http://127.0.0.1:3000/" }).origin, "http://127.0.0.1:3000")
  for (const bad of ["http://crossclause.example.test", "ftp://crossclause.example.test", "https://example.test/workspace", "https://user@example.test"]) {
    assert.throws(() => authSettings({ ...env, CROSSCLAUSE_ORIGIN: bad }), ConfigurationError)
  }
  assert.throws(() => authSettings({ ...env, CROSSCLAUSE_AUTH_SECRET: "short" }), ConfigurationError)
})

test("OPS-002 first-owner provisioning applies the new password rules before touching the database", async () => {
  const reached = Error("database reached")
  const pool = { connect: async () => { throw reached } }
  const owner = { email: "owner@example.test", name: "Synthetic Owner", organisation: "Synthetic Studio" }
  for (const password of ["A1!bcdefg", "a1!bcdefgh", "A1!BCDEFGH", "Ab!cdefghi", "A1bcdefghi", "A1!" + "b".repeat(126)]) {
    await assert.rejects(provisionFirstOwner(pool, { ...owner, password }), /10–128 character password/)
  }
  await assert.rejects(provisionFirstOwner(pool, { ...owner, password: "A1!bcdefgh" }), error => error === reached)
})
