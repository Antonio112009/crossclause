// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { authSettings, ConfigurationError } from "../../src/server/config.ts"

const env = {
  CROSSCLAUSE_ORIGIN: "https://crossclause.example.test",
  CROSSCLAUSE_AUTH_SECRET: "synthetic-secret-length-fixture-265",
  CROSSCLAUSE_AUTH_DATABASE_URL: "postgresql://test@localhost/auth",
  CROSSCLAUSE_DATABASE_URL: "postgresql://test@localhost/application",
}

test("OPS-001 authentication configuration fails closed with a named missing setting", () => {
  for (const key of Object.keys(env)) {
    assert.throws(() => authSettings({ ...env, [key]: "" }),
      error => error instanceof ConfigurationError && error.message.includes(key))
  }
})

test("OPS-002 only a loopback origin can run authentication without HTTPS", () => {
  assert.equal(authSettings(env).origin, env.CROSSCLAUSE_ORIGIN)
  assert.equal(authSettings({ ...env, CROSSCLAUSE_ORIGIN: "http://127.0.0.1:3000/" }).origin, "http://127.0.0.1:3000")
  for (const bad of ["http://crossclause.example.test", "https://example.test/workspace", "https://user@example.test"]) {
    assert.throws(() => authSettings({ ...env, CROSSCLAUSE_ORIGIN: bad }), ConfigurationError)
  }
  assert.throws(() => authSettings({ ...env, CROSSCLAUSE_AUTH_SECRET: "short" }), ConfigurationError)
})
