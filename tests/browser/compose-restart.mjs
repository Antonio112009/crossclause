// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { PNG } from "pngjs"
import { chromium } from "playwright"
import { enrolFirstSession } from "./first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const [docker, ...compose] = process.argv.slice(2)
const browser = await chromium.launch(process.env.CROSSCLAUSE_SMOKE_PDF ? { channel: "chromium" } : {})

try {
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const recoveryCode = await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  if (process.env.CROSSCLAUSE_SMOKE_RECOVERY_CODE_FILE) {
    writeFileSync(process.env.CROSSCLAUSE_SMOKE_RECOVERY_CODE_FILE, recoveryCode, { flag: "wx", mode: 0o600 })
  }
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation")[0].nextHopProtocol), "h2")
  const sessionCookie = (await context.cookies(origin)).find(cookie => cookie.name.endsWith("session_token"))
  assert(sessionCookie?.secure && sessionCookie.httpOnly)
  console.log("OPS-001 Chromium negotiated HTTP/2 and received a secure HttpOnly session cookie.")
  await page.getByRole("link", { name: /Synthetic Organisation/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  await page.goto(page.url() + "/letterheads")
  await page.getByLabel("Letterhead name", { exact: true }).fill("Restart fixture letterhead")
  const logo = new PNG({ width: 16, height: 8 })
  for (let offset = 0; offset < logo.data.length; offset += 4) logo.data.set([35, 75, 120, 255], offset)
  await page.getByLabel("Company logo", { exact: true }).setInputFiles({
    name: "restore-fixture.png", mimeType: "image/png", buffer: PNG.sync.write(logo),
  })
  const sample = page.frameLocator('iframe[title="Sample contract layout"]')
  await sample.getByRole("img", { name: "Company logo", exact: true }).waitFor()
  await page.getByRole("button", { name: "Create letterhead", exact: true }).click()
  await page.waitForURL(url => url.searchParams.has("letterhead"))
  await page.goto(origin + "/workspace")
  await page.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await page.getByRole("button", { name: "Apply language", exact: true }).click()
  await page.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await page.getByRole("link", { name: /Synthetic Organisation/ }).click()
  await page.getByLabel("Название проекта", { exact: true }).fill("Restart fixture project")
  await page.getByRole("button", { name: "Создать проект", exact: true }).click()
  await page.getByRole("heading", { name: "Restart fixture project", exact: true }).waitFor()
  await page.getByLabel("Название договора", { exact: true }).fill("Restart fixture contract")
  const streamHeaders = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/events") && response.status() === 200)
  await page.getByRole("button", { name: "Создать пустой черновик", exact: true }).click()
  await page.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  assert.match((await streamHeaders).headers()["content-type"], /^text\/event-stream/)
  console.log("COL-003 the working draft opened its same-origin event stream through the HTTPS proxy.")

  const contract = page.url()
  const body = "The parties will exchange signed copies within seven days."
  await page.locator(".clause-body p").first().click()
  await page.keyboard.insertText(body)
  await page.getByText(body, { exact: true }).waitFor()
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
  await page.goto(contract + "?revision=2")
  await page.getByText("Revision 2 · Read only", { exact: true }).waitFor()
  await page.getByText(body, { exact: true }).waitFor()
  const revision = page.url()
  const chatEnabled = process.env.CROSSCLAUSE_LOCAL_CHAT === "1"
  const localQuestion = "Show the saved clause about signing"
  if (chatEnabled) {
    await page.goto(origin + "/workspace")
    await page.getByLabel("Язык интерфейса", { exact: true }).selectOption("en-GB")
    await page.getByRole("button", { name: "Применить язык", exact: true }).click()
    await page.getByRole("heading", { name: "Organisations", exact: true }).waitFor()
    await page.goto(contract)
    await page.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
    const chat = page.getByRole("region", { name: "Chat", exact: true })
    await chat.getByRole("textbox", { name: "Ask about this agreement", exact: true }).fill(localQuestion)
    await chat.getByRole("button", { name: "Send message", exact: true }).click()
    await chat.getByText(body, { exact: false }).waitFor()
    await page.goto(origin + "/workspace")
    await page.getByLabel("Interface language", { exact: true }).selectOption("ru")
    await page.getByRole("button", { name: "Apply language", exact: true }).click()
    await page.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  }
  await page.goto(contract + "/versions")
  await page.getByLabel("Snapshot name for revision 2", { exact: true }).fill("Queued before restart")
  await page.getByRole("button", { name: "Save snapshot", exact: true }).click()
  await page.getByRole("link", { name: "Check integrity of snapshot Queued before restart", exact: true }).click()
  const runs = page.getByRole("region", { name: "Saved check runs", exact: true })
  await runs.waitFor()
  execFileSync(docker, [...compose, "stop", "integrity-worker"], { stdio: "inherit", timeout: 15_000 })
  await runs.getByRole("button", { name: "Queue selected checks", exact: true }).click()
  await runs.getByText("queued", { exact: true }).waitFor()
  const checks = page.url()
  await page.close()

  execFileSync(docker, [...compose, "down"], { stdio: "inherit", timeout: 60_000 })
  execFileSync(docker, [...compose, "up", "-d", "--wait", "--wait-timeout", "90"], { stdio: "inherit", timeout: 105_000 })
  const address = execFileSync(docker, [...compose, "port", "web", "3000"], { timeout: 10_000 })
  writeFileSync(process.env.CROSSCLAUSE_SMOKE_UPSTREAM, address)

  const reopened = await context.newPage()
  reopened.setDefaultTimeout(10_000)
  await reopened.goto(origin + "/workspace")
  await reopened.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await reopened.getByLabel("Язык интерфейса", { exact: true }).selectOption("en-GB")
  await reopened.getByRole("button", { name: "Применить язык", exact: true }).click()
  await reopened.getByRole("heading", { name: "Organisations", exact: true }).waitFor()
  await reopened.goto(contract)
  await reopened.getByRole("heading", { name: "Restart fixture contract", exact: true, level: 1 }).waitFor()
  await reopened.getByText(body, { exact: true }).waitFor()
  if (chatEnabled) {
    await reopened.locator(".document-actions").getByRole("button", { name: "Chat", exact: true }).click()
    const chat = reopened.getByRole("region", { name: "Chat", exact: true })
    await chat.getByText(localQuestion, { exact: true }).waitFor()
    await chat.getByText(body, { exact: false }).waitFor()
    console.log("AST-005 private local conversation history survived a full Compose restart.")
  }
  await reopened.goto(checks)
  const reopenedRuns = reopened.getByRole("region", { name: "Saved check runs", exact: true })
  for (let attempt = 0; attempt < 8; attempt++) {
    await reopenedRuns.waitFor()
    if (await reopenedRuns.getByText("completed", { exact: true }).count()) break
    await reopenedRuns.getByRole("button", { name: "Refresh run status", exact: true }).click()
    await reopened.waitForLoadState()
  }
  await reopenedRuns.getByText("completed", { exact: true }).waitFor()
  console.log("REV-001 the integrity worker completed a queued run after a full Compose restart.")
  await reopened.goto(revision)
  await reopened.getByText("Revision 2 · Read only", { exact: true }).waitFor()
  await reopened.getByText(body, { exact: true }).waitFor()
  const download = reopened.waitForEvent("download")
  await reopened.getByRole("button", { name: "Download DOCX draft", exact: true }).click()
  const file = await download
  assert.match(file.suggestedFilename(), /[.]docx$/)
  const contents = execFileSync("unzip", ["-p", await file.path(), "word/document.xml"], { encoding: "utf8" })
  assert(contents.includes(body))
  console.log("The working draft and its fixed revision reopened after restarting Compose, and the DOCX retained the saved text.")

  await reopened.goto(contract + "/versions")
  await reopened.getByRole("link", { name: "Print view for snapshot Queued before restart", exact: true }).click()
  const namedExport = reopened.waitForEvent("download")
  await reopened.getByRole("link", { name: "Download Word draft", exact: true }).click()
  const namedContents = execFileSync("unzip", ["-p", await (await namedExport).path(), "word/document.xml"], { encoding: "utf8" })
  assert(namedContents.includes(body))
  if (process.env.CROSSCLAUSE_SMOKE_PDF) {
    const pdfDownload = reopened.waitForEvent("download")
    await reopened.getByRole("button", { name: "Download PDF draft", exact: true }).click()
    const pdf = await pdfDownload
    assert.equal(pdf.suggestedFilename(), "crossclause-draft-revision-2.pdf")
    const text = execFileSync("pdftotext", ["-layout", await pdf.path(), "-"], { encoding: "utf8" })
    assert(text.includes(body))
    assert(!text.includes("Queued before restart"))
    console.log("DOC-006 the isolated Compose renderer returned a searchable PDF of the fixed revision.")

    await reopened.goto(contract)
    await reopened.getByRole("button", { name: "Preview saved contract", exact: true }).click()
    const preview = reopened.getByRole("dialog", { name: "Client preview", exact: true })
    await preview.getByText("Saved revision 2", { exact: true }).waitFor()
    const prepared = reopened.waitForResponse(response => response.url() === contract + "/preview/pdf?revision=2" &&
      response.request().method() === "POST")
    await preview.getByRole("button", { name: "Show PDF pages", exact: true }).click()
    const response = await prepared
    assert.equal(response.status(), 200)
    assert.equal(response.headers()["content-type"], "application/pdf")
    await preview.locator('iframe[title="Paginated contract"]').waitFor()
    const pageText = execFileSync("pdftotext", ["-layout", "-", "-"], { input: await response.body(), encoding: "utf8" })
    assert.equal(pageText, text)
    console.log("DOC-009 the editor preview showed the same searchable revision through the isolated Compose renderer.")
  }
} finally {
  await browser.close()
}
