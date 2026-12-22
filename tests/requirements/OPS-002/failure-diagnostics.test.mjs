// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { ConfigurationError } from "../../../src/server/config.ts"
import { renderClientPdf } from "../../../src/server/client-pdf.ts"
import { reportFailure } from "../../../src/server/diagnostics.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

const secret = "Confidential supply price of 48,000"

function recorded(t, report) {
  const lines = []
  t.mock.method(console, "error", line => lines.push(line))
  report()
  return lines.map(line => JSON.parse(line))
}

test("OPS-002 a failure record names its cause without the message or saved values", t => {
  const failure = Object.assign(new TypeError(`${secret}\n    at ${secret.replaceAll(" ", "")} (/private/contract.ts:1:1)`), {
    code: "23505", table: "contract_revision", constraint: "contract_revision_pkey",
    detail: `Key (title)=(${secret}) already exists.`, column: secret, where: secret, parameters: [secret],
  })
  const [record, ...rest] = recorded(t, () => reportFailure("database", failure))
  assert.equal(rest.length, 0)
  assert.equal(record.event, "internal_failure")
  assert.equal(record.area, "database")
  assert.equal(record.type, "TypeError")
  assert.equal(record.code, "23505")
  assert.equal(record.table, "contract_revision")
  assert.equal(record.constraint, "contract_revision_pkey")
  assert(!Number.isNaN(Date.parse(record.time)))
  assert.match(record.location[0], /failure-diagnostics\.test\.mjs:\d+:\d+$/)
  const written = JSON.stringify(record)
  assert(!written.includes("48,000") && !written.includes("/private/contract.ts"))
})

test("OPS-002 a schema failure names the missing object and rejects any other message text", t => {
  const report = message => reportFailure("database", Object.assign(new Error(message), { code: "42P01" }))
  const records = recorded(t, () => {
    report('relation "crossclause.project" does not exist')
    report(`relation "${secret}" does not exist`)
  })
  assert.deepEqual(records.map(record => record.object), ["crossclause.project", undefined])
  assert(!JSON.stringify(records).includes(secret))
})

test("OPS-002 repeated failures are recorded once a minute and navigation signals are ignored", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 22) })
  const fail = () => reportFailure("readiness", Object.assign(new Error(secret), { code: "ECONNREFUSED" }))
  const records = recorded(t, () => {
    for (let attempt = 0; attempt < 3; attempt++) fail()
    t.mock.timers.tick(60_000)
    fail()
    const handled = new Error(secret)
    reportFailure("database", handled)
    reportFailure("request", handled)
    reportFailure("request", Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/sign-in;307;" }))
    reportFailure("request", secret)
  })
  assert.deepEqual(records.map(record => [record.area, record.type]), [
    ["readiness", "Error"], ["readiness", "Error"], ["database", "Error"], ["request", "string"],
  ])
  assert(!JSON.stringify(records).includes(secret))
})

test("OPS-002 a configuration failure names the missing setting", t => {
  const [record] = recorded(t, () => reportFailure("authentication", new ConfigurationError("Missing required setting CROSSCLAUSE_ORIGIN")))
  assert.equal(record.reason, "Missing required setting CROSSCLAUSE_ORIGIN")
})

test("OPS-002 an unreachable PDF renderer is recorded and a cancelled download is not", async t => {
  const lines = []
  t.mock.method(console, "error", line => lines.push(line))
  assert.equal(await renderClientPdf(secret, "/nonexistent/renderer.sock"), null)
  const cancelled = new AbortController()
  const pending = renderClientPdf(secret, "/nonexistent/other.sock", cancelled.signal)
  cancelled.abort()
  assert.equal(await pending, null)
  assert.equal(lines.length, 1)
  const record = JSON.parse(lines[0])
  assert.equal(record.area, "pdf-renderer")
  assert.equal(record.code, "ENOENT")
  assert(!lines[0].includes(secret))
})

test("OPS-002 the server log identifies missing database tables without contract text", () =>
  runBrowserFixture("tests/requirements/OPS-002/failure-diagnostics-browser.mjs"))
