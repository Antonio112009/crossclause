// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { changeOrganisationMemberRole, listOrganisationMembers } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const heading = "Synthetic export access agreement"
const wording = "Synthetic wording remains readable after an export role changes."

const renderer = createServer(async (request, response) => {
  const page = await browser.newPage()
  try {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    await page.setContent(Buffer.concat(chunks).toString("utf8"))
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
    response.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length }).end(pdf)
  } catch {
    response.writeHead(503).end()
  } finally {
    await page.close()
  }
})
renderer.listen(process.env.CROSSCLAUSE_PDF_SOCKET)
await once(renderer, "listening")

try {
  const owner = await browser.newPage()
  const editorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const editor = await editorContext.newPage()
  const fixed = await editorContext.newPage()
  for (const page of [owner, editor, fixed]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Export access project"))
  assert(await createContract(pool, scope, heading))
  const { draft } = await readContract(pool, scope)
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: wording }] }]
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).status, "saved")
  const project = workspace + "/projects/" + scope.projectId
  await owner.goto(project + "/people")
  const colleague = { email: "export-editor@example.test", name: "Synthetic Export Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  async function setRole(role) {
    const member = (await listOrganisationMembers(pool, scope)).find(person => person.name === colleague.name)
    assert(member)
    assert.equal(await changeOrganisationMemberRole(pool, scope, {
      accountId: member.id, version: member.version, roleEvent: member.roleEvent, requestId: randomUUID(), role,
    }), "saved")
  }

  const contract = project + "/contracts/" + scope.contractId
  const previewHref = contract + "/preview?revision=2"
  await editor.goto(contract)
  await fixed.goto(contract + "?revision=2")
  const canvas = editor.getByTestId("canvas")
  await canvas.locator(".tiptap[contenteditable=true]").getByText(wording, { exact: true }).waitFor()
  const allowed = await fixed.request.head(previewHref)
  assert.equal(allowed.status(), 200)
  assert.match(allowed.headers()["cache-control"], /private.*no-store/)
  const switchedAccount = await fixed.request.head(previewHref, { headers: { "X-Crossclause-Actor": scope.actorId } })
  assert.equal(switchedAccount.status(), 404)
  const check = fixed.waitForRequest(request => request.url() === previewHref && request.method() === "HEAD")
  const before = fixed.waitForEvent("download")
  await button(fixed, "Download DOCX draft").click()
  const actor = (await listOrganisationMembers(pool, scope)).find(person => person.name === colleague.name)
  assert.equal((await check).headers()["x-crossclause-actor"], actor.id)
  assert.match((await before).suggestedFilename(), /\.docx$/i)

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  await canvas.locator(".tiptap[contenteditable=false]").waitFor()
  await button(editor, "Download DOCX draft").waitFor()
  assert.equal((await editor.request.head(previewHref)).status(), 200)
  await button(editor, "Pages").click()
  await editor.getByRole("navigation", { name: "Document pages" }).locator("canvas[data-rendered='true']").first().waitFor()
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")
  await canvas.locator(".tiptap[contenteditable=true]").waitFor()

  await button(editor, "Preview saved contract").click()
  const dialog = editor.getByRole("dialog", { name: "Client preview", exact: true })
  await dialog.frameLocator("iframe[title='Saved client document']").getByText(wording, { exact: true }).waitFor()
  await setRole("reader")
  await dialog.waitFor({ state: "detached" })
  assert.equal(await button(editor, "Download DOCX draft").count(), 0)
  assert.equal(await editor.getByRole("navigation", { name: "Document pages" }).count(), 0)
  assert.equal(await editor.locator(".draft-page-thumbnail").count(), 0)
  await canvas.locator(".tiptap[contenteditable=false]").getByText(wording, { exact: true }).waitFor()

  let downloaded = false
  fixed.on("download", () => { downloaded = true })
  await button(fixed, "Download DOCX draft").click()
  await fixed.getByRole("status").filter({ hasText: "Could not export DOCX. Try again." }).waitFor()
  assert.equal(downloaded, false)
  assert.equal((await fixed.request.head(previewHref)).status(), 404)

  await setRole("editor")
  await button(editor, "Download DOCX draft").waitFor()
  await editor.getByRole("navigation", { name: "Document pages" }).locator("canvas[data-rendered='true']").first().waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)

  const restored = fixed.waitForEvent("download")
  await button(fixed, "Download DOCX draft").click()
  assert.match((await restored).suggestedFilename(), /\.docx$/i)
  downloaded = false
  await fixed.context().clearCookies()
  const unauthenticated = await fixed.request.head(previewHref, { maxRedirects: 0 })
  assert.equal(unauthenticated.status(), 307)
  assert.equal(new URL(unauthenticated.headers().location, origin).pathname, "/sign-in")
  const attempted = fixed.waitForEvent("requestfailed", request => request.url() === previewHref && request.method() === "HEAD")
  await button(fixed, "Download DOCX draft").click()
  await attempted
  await fixed.getByRole("status").filter({ hasText: "Could not export DOCX. Try again." }).waitFor()
  assert.equal(downloaded, false)
} finally {
  await Promise.all([new Promise(resolve => renderer.close(resolve)), browser.close(), pool.end()])
}
