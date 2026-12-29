// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("ORG-004 export controls follow the current grant and an open saved revision checks before export", async () => {
  const directory = await mkdtemp(join(tmpdir(), "crossclause-export-access-"))
  try {
    await runBrowserFixture("tests/requirements/ORG-004/export-access-browser.mjs", {
      ...process.env, CROSSCLAUSE_PDF_SOCKET: join(directory, "renderer.sock"),
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
