// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { createHmac, randomBytes } from "node:crypto"
import test from "node:test"
import { Pool } from "pg"
import { getMigrations } from "better-auth/db/migration"
import { authenticationRequest, organisationRequest } from "../../src/server/access-http.ts"
import { createAuthRuntime } from "../../src/server/auth.ts"
import { OwnerAlreadyProvisioned, provisionFirstOwner } from "../../src/server/provision-owner.ts"

const origin = "http://127.0.0.1:3000"
const email = "owner@example.test"
const password = "Synthetic-owner-53"
const otherOrganisation = "20000000-0000-4000-8000-000000000001"
const database = (user, secret) => `postgresql://${user}:${secret}@127.0.0.1/crossclause`

function cookieJar() {
  const values = new Map()
  return {
    header: () => [...values].map(([key, value]) => key + "=" + value).join("; "),
    capture(response) {
      for (const header of response.headers.getSetCookie()) {
        const [pair] = header.split(";")
        const index = pair.indexOf("=")
        const key = pair.slice(0, index)
        const value = pair.slice(index + 1)
        if (!value || /;\s*max-age=0(?:;|$)/i.test(header)) values.delete(key)
        else values.set(key, value)
      }
    },
  }
}

function totp(uri) {
  const { searchParams } = new URL(uri)
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const input = searchParams.get("secret").toUpperCase().replace(/=+$/, "")
  let bits = ""
  for (const char of input) {
    const index = alphabet.indexOf(char)
    assert(index >= 0)
    bits += index.toString(2).padStart(5, "0")
  }
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)))
  const digits = Number(searchParams.get("digits") ?? "6")
  const period = Number(searchParams.get("period") ?? "30")
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / period)))
  const algorithm = searchParams.get("algorithm")?.toLowerCase() ?? "sha1"
  const digest = createHmac(algorithm, bytes).update(counter).digest()
  const offset = digest[digest.length - 1] & 15
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits
  return String(code).padStart(digits, "0")
}

test("OPS-001 OPS-002 and ORG-004 provision once and deny organisation reads until MFA and membership are confirmed", async t => {
  const migration = new Pool({ connectionString: database("crossclause_migrator", "crossclause-migrator-fixture") })
  const runtime = createAuthRuntime({
    origin, secret: randomBytes(32).toString("base64"),
    authDatabaseUrl: database("crossclause_auth_app", "crossclause-auth-fixture"),
    applicationDatabaseUrl: database("crossclause_app", "crossclause-adapter-fixture"),
  })
  t.after(() => Promise.all([migration.end(), runtime.authPool.end(), runtime.applicationPool.end()]))

  const plan = await getMigrations(runtime.auth.options)
  assert.deepEqual([...plan.toBeAdded, ...plan.toBeCreated, ...plan.toBeAddedIndexes, ...plan.schemaProblems], [])
  await assert.rejects(runtime.authPool.query("SELECT FROM crossclause.organisation"), { code: "42501" })
  await assert.rejects(runtime.applicationPool.query('SELECT FROM crossclause_auth."user"'), { code: "42501" })

  const browser = cookieJar()
  async function post(path, body, requestOrigin = origin, jar = browser) {
    const response = await authenticationRequest(runtime, new Request(origin + "/api/auth/" + path, {
      method: "POST",
      headers: { origin: requestOrigin, cookie: jar.header(), "content-type": "application/json" },
      body: JSON.stringify(body),
    }))
    jar.capture(response)
    return response
  }
  function getOrganisation(id, cookie = browser.header()) {
    return organisationRequest(runtime, new Request(origin + "/api/organisations/" + id, { headers: { cookie } }), id)
  }

  assert.equal((await post("sign-up/email", { email, password, name: "Synthetic Owner" })).status, 404)
  assert.equal((await post("sign-in/email", { email, password }, "https://unrelated.example")).status, 403)
  const input = { email, password, name: "Synthetic Owner", organisation: "Private Organisation" }
  await assert.rejects(provisionFirstOwner(migration, { ...input, password: "short" }), /12–128/)
  const attempts = await Promise.allSettled([provisionFirstOwner(migration, input), provisionFirstOwner(migration, input)])
  const successes = attempts.filter(result => result.status === "fulfilled")
  assert.equal(successes.length, 1, attempts.filter(result => result.status === "rejected").map(result => result.reason.message).join(", "))
  assert(attempts.find(result => result.status === "rejected").reason instanceof OwnerAlreadyProvisioned)
  const { organisationId } = successes[0].value
  assert.equal((await getOrganisation(organisationId)).status, 401)

  const login = await post("sign-in/email", { email, password })
  assert.equal(login.status, 200)
  assert.deepEqual(await login.json(), { ok: true })
  assert.equal((await getOrganisation(organisationId)).status, 403)

  const setup = await post("two-factor/enable", { password })
  assert.equal(setup.status, 200)
  const { totpURI, backupCodes } = await setup.json()
  assert.equal((await getOrganisation(organisationId)).status, 403)
  assert.equal((await post("two-factor/verify-totp", { code: totp(totpURI) })).status, 200)
  const own = await getOrganisation(organisationId)
  assert.equal(own.status, 200)
  assert.equal(own.headers.get("cache-control"), "private, no-store")
  assert.deepEqual(await own.json(), { id: organisationId, name: "Private Organisation", isolated: true, role: "owner" })
  assert.equal((await getOrganisation(otherOrganisation)).status, 404)

  // A fresh device must complete the challenge before the organisation endpoint accepts its session.
  const secondDevice = cookieJar()
  const challenge = await post("sign-in/email", { email, password }, origin, secondDevice)
  assert.equal(challenge.status, 200)
  assert.equal((await challenge.json()).twoFactorRedirect, true)
  assert.equal((await getOrganisation(organisationId, secondDevice.header())).status, 401)
  const recovery = await post("two-factor/verify-backup-code", { code: backupCodes[0] }, origin, secondDevice)
  assert.equal(recovery.status, 200)
  assert.equal((await getOrganisation(organisationId, secondDevice.header())).status, 200)

  const staleCookie = secondDevice.header()
  assert.equal((await post("sign-out", {}, origin, secondDevice)).status, 200)
  assert.equal((await getOrganisation(organisationId, staleCookie)).status, 401)
})
