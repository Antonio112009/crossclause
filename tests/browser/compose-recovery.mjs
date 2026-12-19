// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"
import { enrolFirstSession } from "./first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const [contract, snapshotId, codeFile] = process.argv.slice(2)
const savedText = "The parties will exchange signed copies within seven days."
const savedRevision = origin + contract + "?revision=2"
const wordCopy = origin + contract + "/versions/" + snapshotId + "/print/word"
const browser = await chromium.launch()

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
  await owner.goto(wordCopy.replace(/\/word$/, ""))
  const download = owner.waitForEvent("download")
  await owner.getByRole("link", { name: "Download Word draft", exact: true }).click()
  const file = await download
  assert.match(file.suggestedFilename(), /[.]docx$/)
  const contents = execFileSync("unzip", ["-p", await file.path(), "word/document.xml"], { encoding: "utf8" })
  assert(contents.includes(savedText))

  const outsider = await openPage()
  await enrolFirstSession(outsider, { origin, email: "recovery-outsider@example.test", password })
  await outsider.getByRole("link", { name: /Separate recovery fixture organisation/ }).waitFor()
  assert.equal(await outsider.getByRole("link", { name: /Synthetic Organisation/ }).count(), 0)
  const hidden = await outsider.request.get(savedRevision, { maxRedirects: 0 })
  assert.equal(hidden.status(), 404)
  assert(!(await hidden.text()).includes(savedText))
  const denied = await outsider.request.get(wordCopy, { maxRedirects: 0 })
  assert.equal(denied.status(), 404)
  assert.equal(denied.headers()["content-disposition"], undefined)
  assert(!(await denied.text()).includes(savedText))
} finally {
  await browser.close()
}
