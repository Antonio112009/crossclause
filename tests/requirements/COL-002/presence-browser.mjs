// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHmac } from "node:crypto"
import { chromium } from "playwright"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const ownerName = "Browser Owner"
const editorName = "Synthetic Co-editor"
const readerName = "Synthetic Live Reader"
const contractTitle = "Shared payment agreement"

function currentCode(key) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const bits = [...key.toUpperCase().replace(/=+$/, "")]
    .map(char => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("")
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const digest = createHmac("sha1", secret).update(counter).digest()
  const offset = digest[digest.length - 1] & 15
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0")
}

const button = (page, name) => page.getByRole("button", { name, exact: true })
const label = (page, name) => page.getByLabel(name, { exact: true })
const text = (page, value) => page.getByText(value, { exact: true })
const roster = page => page.getByRole("list", { name: "Connected colleagues" })
const row = (page, name) => roster(page).getByRole("listitem").filter({ hasText: name })
const editing = participant => participant.getByText(/^Editing/)
const paragraph = page => page.locator(".clause-body p").first()
const caret = (page, name) => text(page.locator(".draft-caret"), name)
const isStream = response => response.request().method() === "GET" &&
  new URL(response.url()).pathname.endsWith("/events") && response.ok()

async function signIn(page, email) {
  await page.goto(origin + "/sign-in")
  await label(page, "Email").fill(email)
  await label(page, "Password").fill(password)
  await button(page, "Sign in").click()
  await page.waitForURL("**/sign-in/second-factor")
  await label(page, "Password").fill(password)
  await button(page, "Continue").click()
  const key = await page.getByTestId("authenticator-key").innerText()
  await label(page, "Authenticator code").fill(currentCode(key))
  await button(page, "Confirm and continue").click()
  await page.waitForURL("**/workspace")
}

async function invite(access, page, name, email, role) {
  await label(access, "Email address").fill(email)
  await access.getByLabel("Project role").selectOption(role)
  await button(access, "Create invitation").click()
  await page.goto(await label(access, "Invitation for " + email).inputValue())
  await label(page, "Invited email address").fill(email)
  await label(page, "Name").fill(name)
  await label(page, "New password").fill(password)
  await button(page, "Create account and accept").click()
  await page.waitForURL("**/sign-in")
  await signIn(page, email)
}

async function select(page, start, end) {
  await page.bringToFront()
  await paragraph(page).evaluate((node, range) => {
    const tiptap = node.closest(".tiptap").editor
    const base = tiptap.view.posAtDOM(node, 0)
    const end = range.end === undefined ? tiptap.view.posAtDOM(node, node.childNodes.length) : base + range.end
    tiptap.view.focus()
    tiptap.commands.setTextSelection({ from: base + range.start, to: end })
  }, { start, end })
}

async function waitForPassage(page, expected) {
  await page.waitForFunction(value => {
    const passage = document.querySelector(".clause-body p")?.cloneNode(true)
    passage?.querySelectorAll(".draft-caret").forEach(marker => marker.remove())
    return passage?.textContent === value
  }, expected)
}

async function change(page, value) {
  await select(page, 0)
  await page.keyboard.insertText(value)
  await waitForPassage(page, value)
  await page.getByRole("status").filter({ hasText: /^Saved/ }).waitFor()
}

async function openDraft(page, url) {
  await Promise.all([page.waitForResponse(isStream), page.goto(url)])
}

async function exercise(browser) {
  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const editorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const owner = await ownerContext.newPage()
  const editor = await editorContext.newPage()
  const reader = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  for (const page of [owner, editor, reader]) {
    page.setDefaultTimeout(7500)
    page.on("pageerror", error => errors.push(error.message))
  }

  await signIn(owner, "owner@example.test")
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await label(owner, "Project name").fill("Agreement review")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Agreement review", exact: true }).waitFor()
  const access = await owner.context().newPage()
  access.setDefaultTimeout(7500)
  await access.goto(owner.url() + "/people")
  await label(owner, "Contract title").fill(contractTitle)
  await button(owner, "Create blank draft").click()
  await owner.waitForURL(/\/contracts\/[a-f0-9-]+$/)
  const contractUrl = owner.url()
  const original = "Pay £30 within ten days."
  await change(owner, original)
  await invite(access, editor, editorName, "co-editor@example.test", "editor")
  await invite(access, reader, readerName, "live-reader@example.test", "reader")
  await Promise.all([openDraft(editor, contractUrl), openDraft(reader, contractUrl)])
  assert.equal(await reader.locator(".tiptap").getAttribute("contenteditable"), "false")

  await text(owner, "2 colleagues").click()
  await editing(row(owner, editorName)).waitFor()
  await text(row(owner, readerName), "Viewing").waitFor()
  await text(editor, "2 colleagues").click()
  await editing(row(editor, ownerName)).waitFor()
  await button(editor, "Read").click()
  await text(row(owner, editorName), "Viewing").waitFor()
  await button(editor, "Write").click()
  await editing(row(owner, editorName)).waitFor()

  const fixed = await owner.context().newPage()
  const fixedStreams = []
  fixed.on("response", response => { if (isStream(response)) fixedStreams.push(response.url()) })
  await fixed.goto(contractUrl + "?revision=1")
  await text(fixed, "Revision 1 · Read only").waitFor()
  assert.equal(await roster(fixed).count(), 0)

  const twin = await editor.context().newPage()
  await openDraft(twin, contractUrl)
  await text(twin, "2 colleagues").waitFor()
  assert.equal(await row(owner, editorName).count(), 1)
  await twin.close()
  let interruptedTab
  await editor.route("**/events?*", route => {
    interruptedTab = new URL(route.request().url()).searchParams.get("tab")
    return route.abort("connectionreset")
  }, { times: 1 })
  const restored = editor.waitForResponse(isStream)
  await button(editor, "Read").click()
  const restoredTab = new URL((await restored).url()).searchParams.get("tab")
  assert(interruptedTab)
  assert.equal(restoredTab, interruptedTab)
  await text(row(owner, editorName), "Viewing").waitFor()
  await button(editor, "Write").click()
  await editing(row(owner, editorName)).waitFor()
  assert.equal(await row(owner, editorName).count(), 1)
  // The roster can close when a disconnected view temporarily has no colleagues.
  await text(editor, "2 colleagues").waitFor()
  if (!await roster(editor).isVisible()) await text(editor, "2 colleagues").click()
  await row(editor, ownerName).waitFor()
  assert.equal(await row(editor, ownerName).count(), 1)

  await select(owner, 4, 7)
  await caret(editor, ownerName).waitFor()
  await text(row(editor, ownerName), "Clause 1").waitFor()
  await select(editor, 4, 7)
  await caret(owner, editorName).waitFor()
  await text(row(owner, editorName), "Clause 1").waitFor()
  await owner.locator(".draft-peer-selection").filter({ hasText: "£30" }).waitFor()
  assert.equal(await fixed.locator(".draft-caret").count(), 0)
  assert.deepEqual(fixedStreams, [])

  await text(reader, "2 colleagues").click()
  await caret(reader, editorName).waitFor()
  await reader.emulateMedia({ media: "print" })
  await caret(reader, editorName).waitFor({ state: "hidden" })
  await roster(reader).waitFor({ state: "hidden" })
  await reader.emulateMedia({ media: "screen" })
  const toggle = reader.getByRole("checkbox", { name: "Show collaborator cursors" })
  await toggle.uncheck()
  await caret(reader, editorName).waitFor({ state: "detached" })
  await text(row(reader, editorName), "Clause 1").waitFor()
  const updated = "Pay £30 within five days."
  await change(owner, updated)
  await waitForPassage(reader, updated)
  assert.equal(await reader.locator(".draft-caret").count(), 0)
  await toggle.check()
  await waitForPassage(editor, updated)
  await select(editor, 4, 7)
  await caret(reader, editorName).waitFor()

  const download = owner.waitForEvent("download")
  await button(owner, "Download DOCX draft").click()
  const file = await download
  const contents = execFileSync("unzip", ["-p", await file.path()], { encoding: "utf8" })
  assert.match(contents, /within five days/)
  for (const name of [ownerName, editorName, readerName]) assert(!contents.includes(name))

  await access.reload()
  await button(access, "Remove access for " + readerName).click()
  await reader.getByRole("heading", { name: "Draft unavailable", exact: true }).waitFor()
  assert.equal(await reader.getByRole("heading", { name: contractTitle, exact: true }).count(), 0)
  assert.equal((await reader.request.get(contractUrl)).status(), 404)
  await text(owner, "1 colleague").waitFor()
  await row(owner, readerName).waitFor({ state: "detached" })
  await editor.close()
  await text(owner, "1 colleague").waitFor({ state: "detached", timeout: 11_000 })
  assert.deepEqual(errors, [])
}

const browser = await chromium.launch()
try {
  await exercise(browser)
} finally {
  await browser.close()
}
