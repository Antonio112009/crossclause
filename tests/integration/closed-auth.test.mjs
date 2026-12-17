// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createHmac, randomBytes, randomUUID } from "node:crypto"
import { once } from "node:events"
import test from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { Pool } from "pg"
import { getMigrations } from "better-auth/db/migration"
import { authenticationRequest, organisationRequest } from "../../src/server/access-http.ts"
import { createAuthRuntime } from "../../src/server/auth.ts"
import { createContract, readContract, saveContract } from "../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../src/server/project-access.ts"
import { listProjectAccessEvents } from "../../src/server/project-access-events.ts"
import { acceptProjectInvitation, issueProjectInvitation, listProjectInvitations, registerProjectInvitee, revokeProjectInvitation } from "../../src/server/project-invitations.ts"
import { createProject, listProjects } from "../../src/server/projects.ts"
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
  const settings = {
    origin, secret: randomBytes(32).toString("base64"),
    authDatabaseUrl: database("crossclause_auth_app", "crossclause-auth-fixture"),
    applicationDatabaseUrl: database("crossclause_app", "crossclause-adapter-fixture"),
  }
  const runtime = createAuthRuntime(settings)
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
  await assert.rejects(provisionFirstOwner(migration, { ...input, password: "short" }), /10–128/)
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

  const passwordOnly = cookieJar()
  assert.equal((await post("sign-in/email", { email, password }, origin, passwordOnly)).status, 200)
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
  assert.equal((await getOrganisation(organisationId, passwordOnly.header())).status, 403)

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

  let projectReaderCookie
  let projectReaderId
  await t.test("ORG-002 project invitations preserve account identity and grant only the selected project", async invitationTest => {
    const pool = runtime.applicationPool
    const ownerScope = { organisationId, actorId: successes[0].value.actorId }
    const projectId = randomUUID()
    const secondProjectId = randomUUID()
    await createProject(pool, ownerScope, projectId, "Project for invitees")
    await createProject(pool, ownerScope, secondProjectId, "Separate project")
    const scope = { ...ownerScope, projectId }
    const invitee = { email: "private-reader@example.test", name: "Synthetic Reader", password }
    const input = { id: randomUUID(), role: "reader", email: invitee.email }
    const unrelated = "10000000-0000-4000-8000-000000000002"
    const otherScope = { ...scope, actorId: unrelated }
    assert.equal(await issueProjectInvitation(pool, settings.secret, otherScope, input), null)
    assert.equal(await issueProjectInvitation(pool, settings.secret, scope, { ...input, role: "owner" }), null)

    const invites = await Promise.all([
      issueProjectInvitation(pool, settings.secret, scope, input),
      issueProjectInvitation(pool, settings.secret, scope, input),
    ])
    assert(invites[0])
    assert.deepEqual(invites[0], invites[1])
    assert.equal((await listProjectInvitations(pool, scope)).length, 1)
    assert.deepEqual(await listProjectInvitations(pool, otherScope), [])
    assert.equal(await revokeProjectInvitation(pool, otherScope, input.id), false)
    assert.equal(await acceptProjectInvitation(pool, invites[0].token, unrelated), null)
    assert.equal(await registerProjectInvitee(pool, invites[0].token, { ...invitee, email: "different@example.test" }), null)

    const expiredId = randomUUID()
    const expired = await issueProjectInvitation(pool, settings.secret, scope, { ...input, id: expiredId })
    await migration.query("UPDATE crossclause.project_invitation SET expires_at = now() - interval '1 minute' WHERE invitation_id = $1", [expiredId])
    assert.equal(await registerProjectInvitee(pool, expired.token, invitee), null)
    const revokedId = randomUUID()
    const revoked = await issueProjectInvitation(pool, settings.secret, scope, { ...input, id: revokedId })
    assert.equal(await revokeProjectInvitation(pool, scope, revokedId), true)
    assert.equal(await registerProjectInvitee(pool, revoked.token, invitee), null)

    const accepted = await Promise.all([
      registerProjectInvitee(pool, invites[0].token, invitee),
      registerProjectInvitee(pool, invites[0].token, invitee),
    ])
    assert.deepEqual(accepted.filter(Boolean), [{ organisationId, projectId }])
    assert.deepEqual(await listProjectInvitations(pool, scope), [])

    const readerBrowser = cookieJar()
    assert.equal((await post("sign-in/email", { email: invitee.email, password }, origin, readerBrowser)).status, 200)
    assert.equal((await getOrganisation(organisationId, readerBrowser.header())).status, 403)
    const setup = await post("two-factor/enable", { password }, origin, readerBrowser)
    assert.equal(setup.status, 200)
    assert.equal((await post("two-factor/verify-totp", { code: totp((await setup.json()).totpURI) }, origin, readerBrowser)).status, 200)
    const organisation = await getOrganisation(organisationId, readerBrowser.header())
    assert.equal(organisation.status, 200)
    assert.equal((await organisation.json()).role, "reader")
    projectReaderCookie = readerBrowser.header()
    const { rows } = await runtime.authPool.query('SELECT id FROM "user" WHERE email = $1', [invitee.email])
    const reader = { organisationId, actorId: rows[0].id }
    projectReaderId = reader.actorId
    assert.deepEqual((await listProjects(pool, reader)).map(project => project.id), [projectId])
    assert.equal(await createContract(pool, { ...reader, projectId, contractId: randomUUID() }, "Reader write"), null)

    const followUp = await issueProjectInvitation(pool, settings.secret, { ...scope, projectId: secondProjectId }, { ...input, id: randomUUID() })
    assert.equal(await registerProjectInvitee(pool, followUp.token, { ...invitee, password: "A-different-test-password1" }), null)
    assert.deepEqual(await acceptProjectInvitation(pool, followUp.token, reader.actorId), { organisationId, projectId: secondProjectId })
    assert.equal(await acceptProjectInvitation(pool, followUp.token, reader.actorId), null)
    assert.deepEqual(new Set((await listProjects(pool, reader)).map(project => project.id)), new Set([projectId, secondProjectId]))

    await invitationTest.test("ORG-002 ORG-004 revoking a project grant closes saved links and cancels outstanding invitations", async () => {
      const contractId = randomUUID()
      await createContract(pool, { ...scope, contractId }, "Private project agreement")
      const readerContract = { ...reader, projectId, contractId }
      assert(await readContract(pool, readerContract))
      const [person] = await listProjectAccess(pool, scope)
      const { grantVersion, ...profile } = person
      assert.deepEqual(profile, { id: reader.actorId, name: invitee.name, email: invitee.email, role: "reader" })
      assert.deepEqual(await listProjectAccess(pool, { ...reader, projectId }), [])
      assert.equal(await revokeProjectAccess(pool, { ...reader, projectId }, reader.actorId, grantVersion), false)
      const outstanding = await issueProjectInvitation(pool, settings.secret, scope, { ...input, id: randomUUID() })

      assert.equal(await revokeProjectAccess(pool, scope, reader.actorId, grantVersion), true)
      assert.equal(await revokeProjectAccess(pool, scope, reader.actorId, grantVersion), true)
      assert.deepEqual(await listProjectAccess(pool, scope), [])
      assert.deepEqual(await listProjectInvitations(pool, scope), [])
      assert.equal(await acceptProjectInvitation(pool, outstanding.token, reader.actorId), null)
      assert.equal(await readContract(pool, readerContract), null)
      assert.deepEqual((await listProjects(pool, reader)).map(project => project.id), [secondProjectId])
      assert.equal((await getOrganisation(organisationId, readerBrowser.header())).status, 200)

      const restored = await issueProjectInvitation(pool, settings.secret, scope, { ...input, id: randomUUID() })
      assert.deepEqual(await acceptProjectInvitation(pool, restored.token, reader.actorId), { organisationId, projectId })
      assert.equal(await revokeProjectAccess(pool, scope, reader.actorId, grantVersion), false)
      assert(await readContract(pool, readerContract))
    })

    await invitationTest.test("OPS-003 project owners see attributed access events without invitation secrets or retries", async () => {
      const { events, earlier } = await listProjectAccessEvents(pool, scope)
      assert.equal(earlier, null)
      assert.deepEqual(events.filter(event => event.request === input.id).map(event => [event.operation, event.actorId]), [
        ["accepted", reader.actorId],
        ["invited", ownerScope.actorId],
      ])
      assert.equal(events.filter(event => event.request === revokedId && event.operation === "invitation_revoked").length, 1)
      assert.equal(events.filter(event => event.operation === "access_removed" && event.resourceId === reader.actorId).length, 1)
      assert(events.every(event => event.actor && Number.isFinite(event.at.getTime())))
      const metadata = JSON.stringify(events)
      assert(!metadata.includes(invitee.email) && !metadata.includes(invites[0].token))
      assert.deepEqual((await listProjectAccessEvents(pool, { ...reader, projectId })).events, [])
      assert.deepEqual((await listProjectAccessEvents(pool, otherScope)).events, [])
      assert.deepEqual((await listProjectAccessEvents(pool, { ...scope, projectId: secondProjectId })).events
        .map(event => event.operation), ["accepted", "invited"])
      await assert.rejects(pool.query("DELETE FROM crossclause.project_access_event"), { code: "42501" })

      for (let index = 0; index < 25; index++) {
        assert(await issueProjectInvitation(pool, settings.secret, scope, { ...input, id: randomUUID() }))
      }
      const latest = await listProjectAccessEvents(pool, scope)
      assert.equal(latest.events.length, 25)
      assert(latest.earlier)
      const older = await listProjectAccessEvents(pool, scope, latest.earlier)
      assert.deepEqual(older.events, events)
    })
  })

  if (process.env.CROSSCLAUSE_NEXT_TEST === "1") {
    await t.test("the production HTTP route can accept a password and set an MFA challenge cookie", async httpTest => {
      const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3000"], {
        env: {
          ...process.env,
          CROSSCLAUSE_ORIGIN: settings.origin,
          CROSSCLAUSE_AUTH_SECRET: settings.secret,
          CROSSCLAUSE_AUTH_DATABASE_URL: settings.authDatabaseUrl,
          CROSSCLAUSE_DATABASE_URL: settings.applicationDatabaseUrl,
        },
        stdio: ["ignore", "inherit", "inherit"],
      })
      const exited = once(server, "exit")
      httpTest.after(async () => {
        if (server.exitCode === null && server.signalCode === null) server.kill("SIGTERM")
        await exited
      })
      let home
      for (let attempt = 0; attempt < 50 && server.exitCode === null; attempt++) {
        home = await fetch(origin, { redirect: "manual", signal: AbortSignal.timeout(1000) }).catch(() => undefined)
        if (home) break
        await delay(100)
      }
      assert(home, "the production server started")
      assert.equal(home.status, 307)
      assert.equal(home.headers.get("location"), "/workspace")
      assert.equal((await fetch(origin + "/api/organisations/" + organisationId)).status, 401)

      const headers = { origin, "content-type": "application/json" }
      const signIn = origin + "/api/auth/sign-in/email"
      const rejected = await fetch(signIn, { method: "POST", headers, body: JSON.stringify({ email: "a".repeat(8192) }) })
      assert.equal(rejected.status, 413)
      const accepted = await fetch(signIn, { method: "POST", headers, body: JSON.stringify({ email, password }) })
      assert.equal(accepted.status, 200)
      assert.deepEqual(await accepted.json(), { twoFactorRedirect: true })
      assert(accepted.headers.getSetCookie().some(cookie => /;\s*httponly(?:;|$)/i.test(cookie)))

      const ownerScope = { organisationId, actorId: successes[0].value.actorId }
      const projectId = randomUUID()
      const contractId = randomUUID()
      const title = "Synthetic private revision"
      await createProject(runtime.applicationPool, ownerScope, projectId, "Project outside the reader grant")
      await createContract(runtime.applicationPool, { ...ownerScope, projectId, contractId }, title)
      const shared = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}?revision=1`
      const anonymous = await fetch(origin + shared, { redirect: "manual" })
      assert.equal(anonymous.status, 307)
      const next = new URL(anonymous.headers.get("location"), origin)
      assert.equal(next.pathname, "/sign-in")
      assert.equal(next.searchParams.get("next"), shared)

      await httpTest.test("COL-001 opening a shared revision never grants access to an unassigned reader", async () => {
        assert(projectReaderCookie)
        const denied = await fetch(origin + shared, { headers: { cookie: projectReaderCookie } })
        assert.equal(denied.status, 404)
        assert(!(await denied.text()).includes(title))
        const ownerRevision = await fetch(origin + shared, { headers: { cookie: browser.header() } })
        assert.equal(ownerRevision.status, 200)
        const html = await ownerRevision.text()
        assert(html.includes(title))
        assert(html.includes("Revision 1 · Read only"))
      })

      await httpTest.test("COL-003 readers receive saved revisions and an open stream closes on revocation", async () => {
        const path = origin + shared.split("?")[0] + "/events"
        const readerHeaders = { cookie: projectReaderCookie }
        assert.equal((await fetch(path)).status, 401)
        assert.equal((await fetch(path, { headers: readerHeaders })).status, 404)
        assert.equal((await fetch(path, { headers: { cookie: browser.header(), origin: "https://other.example.test" } })).status, 404)

        const pool = runtime.applicationPool
        const projectScope = { ...ownerScope, projectId }
        const invitation = await issueProjectInvitation(pool, settings.secret, projectScope,
          { id: randomUUID(), role: "reader", email: "private-reader@example.test" })
        assert.deepEqual(await acceptProjectInvitation(pool, invitation.token, projectReaderId), { organisationId, projectId })
        const readerTab = randomUUID()
        const reader = await fetch(path + "?after=1&mode=editing&tab=" + readerTab,
          { headers: readerHeaders, signal: AbortSignal.timeout(8000) })
        assert.equal(reader.status, 200)
        assert.match(reader.headers.get("content-type"), /^text\/event-stream/)
        assert.equal(reader.headers.get("cache-control"), "private, no-store")

        async function readUntil(stream, phrase) {
          const decoder = new TextDecoder()
          let text = ""
          while (!text.includes(phrase)) {
            const chunk = await stream.read()
            if (chunk.done) throw Error("The stream closed before " + phrase)
            text += decoder.decode(chunk.value, { stream: true })
          }
          return text
        }

        const channel = reader.body.getReader()
        try {
          const ownerTab = randomUUID()
          const ownerEvents = await fetch(path + "?after=1&mode=editing&tab=" + ownerTab, {
            headers: { cookie: browser.header() }, signal: AbortSignal.timeout(8000),
          })
          const observation = ownerEvents.body.getReader()
          try {
            const notice = await readUntil(observation, '"name":"Synthetic Reader"')
            assert.match(notice, /"name":"Synthetic Reader","mode":"viewing"/)
            const position = { revision: 1, anchor: 2, head: 2 }
            const sendCursor = (tab, cookie, cursor, caller = origin) => fetch(path + "?tab=" + tab, {
              method: "POST",
              headers: { origin: caller, "content-type": "application/json", cookie },
              body: JSON.stringify({ cursor, sequence: 1 }),
            })
            assert.equal((await sendCursor(readerTab, projectReaderCookie, position)).status, 404)
            assert.equal((await sendCursor(ownerTab, browser.header(), position, "https://other.example.test")).status, 404)
            assert.equal((await sendCursor(ownerTab, browser.header(), { ...position, revision: 2 })).status, 409)
            assert.equal((await sendCursor(ownerTab, browser.header(), position)).status, 204)
            const broadcast = await readUntil(channel, '"anchor":2,"head":2')
            assert.match(broadcast, /"mode":"editing","cursor":{"revision":1/)
          } finally {
            await observation.cancel().catch(() => undefined)
          }
          const scope = { ...projectScope, contractId }
          const { draft } = await readContract(pool, scope)
          draft.clauses[draft.order[0]].content[0].content = [{ type: "text", text: "Synthetic revision for a reader." }]
          assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
          const text = await readUntil(channel, "Synthetic revision for a reader.")
          assert.match(text, /id: 2\nevent: revision/)
        } finally {
          await channel.cancel().catch(() => undefined)
        }

        const reconnected = await fetch(path + "?after=1", {
          headers: { ...readerHeaders, "last-event-id": "2" }, signal: AbortSignal.timeout(8000),
        })
        const resumed = reconnected.body.getReader()
        try {
          const initial = await readUntil(resumed, ": current")
          assert(!initial.includes("event: revision"))
          const [grant] = await listProjectAccess(pool, projectScope)
          assert(await revokeProjectAccess(pool, projectScope, projectReaderId, grant.grantVersion))
          const end = await readUntil(resumed, "event: unavailable")
          assert.match(end, /event: unavailable\ndata: \{\}\n\n/)
          assert(!end.includes("event: revision"))
          assert.equal((await resumed.read()).done, true)
          assert.equal((await fetch(path, { method: "HEAD", headers: readerHeaders })).status, 404)
        } finally {
          await resumed.cancel().catch(() => undefined)
        }
      })
    })
  }
})
