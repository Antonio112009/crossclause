// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const button = (page, name) => page.getByRole("button", { name, exact: true })
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const exportFiles = await mkdtemp(join(tmpdir(), "crossclause-appearance-"))

async function clientCopies(page, printHref) {
  const print = await page.context().newPage()
  try {
    await print.goto(printHref + "/content")
    const pdf = await print.pdf({ preferCSSPageSize: true, printBackground: true })
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-")
    const rendered = pdf.toString("latin1").replace(/\b(CreationDate|ModDate) \(D:[^)]*\)/g, "$1 (rendered)")
    const response = await page.request.get(printHref + "/word")
    assert.equal(response.status(), 200)
    const file = join(exportFiles, "client-copy.docx")
    await writeFile(file, await response.body())
    const word = execFileSync("unzip", ["-p", file, "word/document.xml", "word/styles.xml"], { encoding: "utf8" })
    return { rendered, word }
  } finally {
    await print.close()
  }
}

try {
  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const owner = await ownerContext.newPage()
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  const home = owner.url()
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Appearance fixture project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Appearance fixture project", exact: true }).waitFor()
  const project = owner.url()
  await owner.getByLabel("Contract title", { exact: true }).fill("Synthetic appearance agreement")
  await owner.getByLabel("Governing law", { exact: true }).selectOption("SC")
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contract = owner.url()
  const [, , organisationId, , projectId, , contractId] = new URL(contract).pathname.split("/")
  const scope = { organisationId, projectId, contractId, actorId }
  const draft = structuredClone(readDraft(null))
  const wording = "Give written notice by the agreed deadline."
  draft.clauses.payment.content[0].content.unshift({ type: "text", text: wording + " " })
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Fixture client copy" })
  assert(snapshot)
  const printHref = `${contract}/versions/${snapshot.id}/print`
  const englishCopies = await clientCopies(owner, printHref)
  assert(englishCopies.word.includes(wording))
  await owner.goto(contract + "?clause=payment")
  const toggle = button(owner, "Dark appearance")
  await owner.getByText("Governing law · Scotland", { exact: true }).waitFor()
  assert.equal(await toggle.getAttribute("aria-pressed"), "false")
  const paper = owner.locator(".paper")
  const canvas = owner.getByTestId("canvas")
  const editor = canvas.locator(".tiptap")
  const payment = canvas.locator('[data-clause="payment"] .clause-body p').first()
  const colours = () => paper.evaluate(element => {
    const style = getComputedStyle(element)
    return { background: style.backgroundColor, ink: style.color }
  })
  const bar = () => owner.locator(".topbar").evaluate(element => getComputedStyle(element).backgroundColor)
  const light = await colours()
  const lightBar = await bar()
  await owner.emulateMedia({ media: "print" })
  const printedLight = await colours()
  await owner.emulateMedia({ media: "screen" })
  await payment.evaluate(element => {
    const host = element.closest(".canvas")
    const editor = element.closest(".tiptap").editor
    const start = editor.view.posAtDOM(element, 0)
    editor.commands.setTextSelection({ from: start + 5, to: start + 15 })
    host.scrollTop += element.getBoundingClientRect().top - host.getBoundingClientRect().top - 180
  })
  const position = () => editor.evaluate(element => {
    const { from, to } = element.editor.state.selection
    return { from, to, top: element.closest(".canvas").scrollTop }
  })
  const prior = await position()
  assert(prior.to > prior.from && prior.top > 0)

  await toggle.press("Enter")
  await owner.locator('.workspace[data-appearance="dark"]').waitFor()
  assert.notEqual(await bar(), lightBar)
  assert.deepEqual(await colours(), light)
  assert.deepEqual(await position(), prior)
  await payment.filter({ hasText: wording }).waitFor()

  await owner.emulateMedia({ media: "print" })
  assert.deepEqual(await colours(), printedLight)
  await owner.emulateMedia({ media: "screen" })
  await owner.reload()
  await owner.locator('.workspace[data-appearance="dark"]').waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)

  const preferences = await owner.evaluate(() => Object.entries(localStorage).filter(([name]) =>
    name.startsWith("crossclause:editor-appearance:")).map(([name, value]) => ({ name, value })))
  assert.equal(preferences.length, 1)
  await owner.goto(project + "/people")
  const readerContext = await browser.newContext({ storageState: { cookies: [], origins: [{ origin, localStorage: preferences }] } })
  const reader = await readerContext.newPage()
  reader.setDefaultTimeout(7500)
  const invitee = { email: "reader@example.test", name: "Appearance reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  await reader.getByText("Governing law · Scotland", { exact: true }).waitFor()
  assert.equal(await button(reader, "Dark appearance").getAttribute("aria-pressed"), "false")
  await owner.goto(contract)
  await owner.locator('.workspace[data-appearance="dark"]').waitFor()
  await toggle.click()
  await owner.locator('.workspace[data-appearance="light"]').waitFor()
  assert.equal(await bar(), lightBar)
  await toggle.press("Enter")
  await owner.locator('.workspace[data-appearance="dark"]').waitFor()

  await owner.goto(home)
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await button(owner, "Apply language").click()
  await owner.getByRole("heading", { name: "Организации", exact: true, level: 1 }).waitFor()
  await owner.goto(contract)
  await owner.getByText("Применимое право · Scotland", { exact: true }).waitFor()
  await owner.getByRole("link", { name: "Изменить применимое право", exact: true }).waitFor()
  await owner.locator('.workspace[data-appearance="dark"]').waitFor()
  assert.equal(await button(owner, "Тёмная тема").getAttribute("aria-pressed"), "true")
  await owner.locator('.outline-item[aria-current="location"]').filter({ hasText: "Payment" }).waitFor()
  await payment.filter({ hasText: wording }).waitFor()
  assert.deepEqual(await colours(), light)
  const russianCopies = await clientCopies(owner, printHref)
  assert.equal(russianCopies.rendered === englishCopies.rendered, true, "Changing appearance and language changed the client PDF")
  assert.equal(russianCopies.word === englishCopies.word, true, "Changing appearance and language changed the client Word content or styles")
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.governingLaw, { code: "SC", customName: null })
} finally {
  await Promise.all([browser.close(), pool.end(), rm(exportFiles, { recursive: true, force: true })])
}
