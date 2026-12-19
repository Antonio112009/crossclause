// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { mapDraftPages } from "../../../src/lib/draft-page-map.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-006 page destinations retain stable clauses across covers, continuations and repagination", () => {
  const headings = [{ clause: "definitions", title: "1. Shared terms" }, { clause: "services", title: "2. Shared terms" },
    { clause: "payment", title: "3. Payment" }]
  const destinations = [{ title: "Contents", page: 1 }, { title: "1.   Shared terms", page: 2 },
    { title: "2. Shared terms", page: 2 }, { title: "3. Payment", page: 4 }]
  const pages = mapDraftPages(headings, destinations, 5)
  assert.deepEqual(pages.byPage, ["definitions", "definitions", "definitions", "payment", "payment"])
  assert.equal(pages.byClause.get("services"), 2)
  destinations[3].page = 3
  assert.equal(mapDraftPages(headings, destinations, 4).byClause.get("payment"), 3)
  assert.equal(mapDraftPages(headings, [...destinations, { title: "3. Payment", page: 4 }], 4), null)
  assert.equal(mapDraftPages(headings, destinations.slice(0, -1), 4), null)
  destinations[3].page = 1
  assert.equal(mapDraftPages(headings, destinations, 4), null)
})

test("UX-006 owners navigate actual saved-page thumbnails and refresh after moving a clause", async () => {
  const directory = await mkdtemp(join(tmpdir(), "crossclause-page-nav-"))
  try {
    await runBrowserFixture("tests/requirements/UX-006/page-thumbnails-browser.mjs", {
      ...process.env, CROSSCLAUSE_PDF_SOCKET: join(directory, "renderer.sock"),
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
