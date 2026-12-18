// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-003 Word and PDF preparation from downloads and page previews preserves audit history and rechecks access", async () => {
  const directory = await mkdtemp("/tmp/cc-pdf-")
  try {
    await runBrowserFixture("tests/requirements/OPS-003/word-export-browser.mjs", {
      ...process.env, CROSSCLAUSE_PDF_SOCKET: join(directory, "renderer.sock"),
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
