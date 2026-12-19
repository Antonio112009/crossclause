// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { checkSavedPdf } from "./compose-pdf.mjs"
import { enrolFirstSession } from "./first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const [contract, snapshotId, codeFile] = process.argv.slice(2)
const savedText = "The parties will exchange signed copies within seven days."
const revision = 2
const contractUrl = origin + contract
const savedRevision = `${contractUrl}?revision=${revision}`
const snapshotPrint = `${contractUrl}/versions/${snapshotId}/print`
const wordCopy = snapshotPrint + "/word"
const pdfEnabled = process.env.CROSSCLAUSE_SMOKE_PDF === "1"
const browser = await chromium.launch(pdfEnabled ? { channel: "chromium" } : {})

async function openPage() {
  const page = await browser.newPage({ ignoreHTTPSErrors: true })
  page.setDefaultTimeout(10_000)
  return page
}

try {
  const owner = await openPage()
  await owner.goto(origin + "/sign-in")
  await owner.getByLabel("Email", { exact: true }).fill("owner@example.test")
  await owner.getByLabel("Password", { exact: true }).fill(password)
  await owner.getByRole("button", { name: "Sign in", exact: true }).click()
  await owner.getByRole("button", { name: "Use a recovery code", exact: true }).click()
  await owner.getByLabel("Recovery code", { exact: true }).fill((await readFile(codeFile, "utf8")).trim())
  await owner.getByRole("button", { name: "Verify", exact: true }).click()
  await owner.waitForURL(origin + "/workspace")
  await owner.getByRole("link", { name: /Synthetic Organisation/ }).waitFor()
  await owner.goto(savedRevision)
  await owner.getByText("Revision 2 · Read only", { exact: true }).waitFor()
  await owner.getByText(savedText, { exact: true }).waitFor()
  await owner.goto(snapshotPrint)
  const download = owner.waitForEvent("download")
  await owner.getByRole("link", { name: "Download Word draft", exact: true }).click()
  const file = await download
  assert.match(file.suggestedFilename(), /[.]docx$/)
  const contents = execFileSync("unzip", ["-p", await file.path(), "word/document.xml"], { encoding: "utf8" })
  assert(contents.includes(savedText))
  if (pdfEnabled) {
    await checkSavedPdf(owner, { contract: contractUrl, revision, savedText, snapshotName: "Queued before restart" })
  }

  const outsider = await openPage()
  await enrolFirstSession(outsider, { origin, email: "recovery-outsider@example.test", password })
  await outsider.getByRole("link", { name: /Separate recovery fixture organisation/ }).waitFor()
  assert.equal(await outsider.getByRole("link", { name: /Synthetic Organisation/ }).count(), 0)
  const deniedRoutes = [{ url: savedRevision }, { url: wordCopy }]
  if (pdfEnabled) {
    deniedRoutes.push({ url: snapshotPrint + "/pdf" }, {
      url: `${contractUrl}/preview/pdf?revision=${revision}`,
      method: "POST",
      headers: { origin },
    })
  }
  for (const { url, ...options } of deniedRoutes) {
    const denied = await outsider.request.fetch(url, { ...options, maxRedirects: 0 })
    assert.equal(denied.status(), 404, url)
    assert.equal(denied.headers()["content-disposition"], undefined, url)
    assert(!denied.headers()["content-type"]?.startsWith("application/pdf"), url)
    assert(!(await denied.text()).includes(savedText), url)
  }
  if (pdfEnabled) console.log("OPS-004 the recovered renderer served both saved-revision PDF views and denied them to an unrelated owner.")
} finally {
  await browser.close()
}
