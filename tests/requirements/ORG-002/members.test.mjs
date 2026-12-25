// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-002 owners remove and restore members without reopening old grants or invitations", () =>
  runBrowserFixture("tests/requirements/ORG-002/members-browser.mjs"))

test("ORG-002 an owner changes non-owner roles without widening project grants or reusing older invitations", () =>
  runBrowserFixture("tests/requirements/ORG-002/member-roles-browser.mjs"))

test("ORG-002 a verified ownership handover is atomic, retryable and restricted to the named accounts", () =>
  runBrowserFixture("tests/requirements/ORG-002/ownership-browser.mjs"))

test("ORG-002 each role keeps to its permissions and invitations expire, can be withdrawn and work once", () =>
  runBrowserFixture("tests/requirements/ORG-002/roles-browser.mjs"))
