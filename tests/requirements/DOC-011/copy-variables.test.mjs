// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("DOC-011 a snapshot copy checks the destination and preserves literals, references and the source revision", () =>
  runBrowserFixture("tests/requirements/DOC-011/copy-variables-browser.mjs"))
