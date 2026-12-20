// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("UX-015 the sheet preference is separate, accessible and absent from exported client copies", async () => {
  const directory = await mkdtemp("/tmp/cc-sheet-")
  try {
    await runBrowserFixture("tests/requirements/UX-015/sheet-appearance-browser.mjs", {
      ...process.env, CROSSCLAUSE_PDF_SOCKET: join(directory, "renderer.sock"), CROSSCLAUSE_SHEET_TEST_FILES: directory,
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
