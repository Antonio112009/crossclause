// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { normaliseLetterheadLogo } from "../../../src/server/letterhead-logo.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("TPL-008 an owner versions a normalised logo and client copies use only the authorised pinned asset", () =>
  runBrowserFixture("tests/requirements/TPL-008/logo-browser.mjs"))


test("TPL-008 server validation rejects a renamed non-image independently of the preview", async () => {
  const invalid = new File(["This renamed file is longer than a PNG header and still contains no image."], "fake.png", { type: "image/png" })
  assert.equal(await normaliseLetterheadLogo(invalid), null)
})
