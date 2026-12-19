// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"

export async function checkSavedPdf(page, { contract, revision, savedText, snapshotName }) {
  const pdfDownload = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download PDF draft", exact: true }).click()
  const pdf = await pdfDownload
  assert.equal(pdf.suggestedFilename(), `crossclause-draft-revision-${revision}.pdf`)
  const text = execFileSync("pdftotext", ["-layout", await pdf.path(), "-"], { encoding: "utf8" })
  assert(text.includes(savedText))
  assert(!text.includes(snapshotName))

  await page.goto(contract)
  await page.getByRole("button", { name: "Preview saved contract", exact: true }).click()
  const preview = page.getByRole("dialog", { name: "Client preview", exact: true })
  await preview.getByText(`Saved revision ${revision}`, { exact: true }).waitFor()
  const prepared = page.waitForResponse(response => response.url() === `${contract}/preview/pdf?revision=${revision}` &&
    response.request().method() === "POST")
  await preview.getByRole("button", { name: "Show PDF pages", exact: true }).click()
  const response = await prepared
  assert.equal(response.status(), 200)
  assert.equal(response.headers()["content-type"], "application/pdf")
  await preview.locator('iframe[title="Paginated contract"]').waitFor()
  const pageText = execFileSync("pdftotext", ["-layout", "-", "-"], { input: await response.body(), encoding: "utf8" })
  assert.equal(pageText, text)
}
