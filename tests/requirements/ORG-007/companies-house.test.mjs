// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { lookupCompaniesHouseProfile } from "../../../src/server/companies-house.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-007 Companies House lookup uses a public number and a server credential", async () => {
  const fixtureKey = "synthetic-companies-key"
  const malicious = await lookupCompaniesHouseProfile("https://example.test/other", fixtureKey, () => {
    throw Error("The invalid value must be rejected before requesting anything")
  })
  assert.equal(malicious.error, "invalidNumber")
  let calls = 0
  const result = await lookupCompaniesHouseProfile(" sc123456 ", fixtureKey, async (url, options) => {
    calls += 1
    assert.equal(url, "https://api.company-information.service.gov.uk/company/SC123456")
    assert.equal(options.headers.authorization, "Basic " + Buffer.from(fixtureKey + ":").toString("base64"))
    assert.equal(options.cache, "no-store")
    assert.equal(options.redirect, "error")
    return Response.json({
      company_name: "Example test company",
      company_number: "SC123456",
      company_status: "active",
      registered_office_address: {
        care_of: "Test caretaker", premises: "Unit 2", address_line_1: "Example Street", po_box: "42", country: "Not specified",
      },
      foreign_company_details: { registration_number: "External record" },
    })
  })
  assert.equal(calls, 1)
  assert.deepEqual(result, { match: { fields: {
    legalName: "Example test company", registrationNumber: "SC123456",
    registeredAddress: "Test caretaker\nUnit 2 Example Street\nPO Box 42",
  }, status: "active" } })
  const unknown = await lookupCompaniesHouseProfile("SC123456", fixtureKey, async () => new Response(null, { status: 404 }))
  assert.equal(unknown.match, null)
  assert.equal(unknown.error, "notFound")
  const unexpected = await lookupCompaniesHouseProfile("SC123456", fixtureKey,
    async () => Response.json({ company_name: "Another company", company_number: "SC123457" }))
  assert.equal(unexpected.match, null)
  assert.equal(unexpected.error, "registryUnavailable")
})

test("ORG-007 Companies House can fill a profile only after presenting the lookup", () =>
  runBrowserFixture("tests/requirements/ORG-007/companies-house-browser.mjs", {
    ...process.env,
    CROSSCLAUSE_COMPANIES_HOUSE_API_KEY: "companies-house-fixture-key",
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${new URL("./companies-house-fixture.mjs", import.meta.url).href}`].filter(Boolean).join(" "),
  }))
