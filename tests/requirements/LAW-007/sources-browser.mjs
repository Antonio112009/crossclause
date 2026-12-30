// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" })
  const external = []
  await context.route("**/*", route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) return route.continue()
    external.push(url.origin)
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: page.url().split("/").at(-1),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Source review"))
  assert(await createContract(pool, scope, "Private client agreement", { id: "sow", version: 1 }))
  await page.goto(page.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId)

  const button = (parent, name) => parent.getByRole("button", { name, exact: true })
  const openChat = button(page.locator(".document-actions"), "Chat")
  const chat = page.getByRole("region", { name: "Chat", exact: true })
  const composer = chat.getByRole("textbox", { name: "Ask about this agreement", exact: true })
  const openSources = button(chat, "Sources")
  const sources = chat.getByRole("region", { name: "Sources", exact: true })
  const search = name => sources.getByRole("searchbox", { name, exact: true })
  const link = name => sources.getByRole("link", { name, exact: true })
  async function checkLink(name, href) {
    const target = link(name)
    await target.waitFor()
    assert.equal(await target.getAttribute("href"), href)
    assert.equal(await target.getAttribute("target"), "_blank")
    assert.equal(await target.getAttribute("referrerpolicy"), "no-referrer")
    const rel = (await target.getAttribute("rel")).split(/\s+/)
    assert(rel.includes("noopener") && rel.includes("noreferrer"))
  }

  await openChat.click()
  const unsent = "Private instruction about the client's proposed payment schedule"
  await composer.fill(unsent)
  await openSources.click()
  const empty = sources.getByText("No bookmarks yet.", { exact: true })
  await empty.waitFor()
  const title = search("Legislation title")
  const keywords = search("Case keywords")
  assert.equal(await title.inputValue(), "")
  assert.equal(await keywords.inputValue(), "")
  assert.equal(await sources.getByRole("link").count(), 0)
  await title.fill("Unfair Contract Terms Act 1977")
  assert.equal(await link("Search judgments").count(), 0)
  await keywords.fill("supplier & buyer")
  await checkLink("Search legislation", "https://www.legislation.gov.uk/all?title=Unfair+Contract+Terms+Act+1977")
  await checkLink("Search judgments", "https://caselaw.nationalarchives.gov.uk/search?query=supplier+%26+buyer")

  const url = "https://www.legislation.gov.uk/ukpga/1977/50/section/2"
  const name = "Section 2 reference"
  const note = "Private reminder for negotiations"
  await button(sources, "Add bookmark").click()
  await sources.getByLabel("Official URL", { exact: true }).fill(url)
  await sources.getByLabel("Bookmark title", { exact: true }).fill(name)
  await sources.getByLabel("Private note (optional)", { exact: true }).fill(note)
  await button(sources, "Save bookmark").click()
  await checkLink(name, url)
  const filter = search("Filter bookmarks")
  await filter.fill("unrelated")
  await sources.getByText("No matching bookmarks.", { exact: true }).waitFor()
  assert.equal(await link(name).count(), 0)
  await filter.fill("NEGOTIATIONS")
  await sources.getByText(note, { exact: true }).waitFor()
  await button(sources, "Close sources").click()
  await composer.waitFor()
  assert.equal(await composer.inputValue(), unsent)
  assert.equal(await openSources.getAttribute("aria-expanded"), "false")

  await page.reload()
  await openChat.click()
  await openSources.click()
  await checkLink(name, url)
  await sources.getByText(note, { exact: true }).waitFor()
  await button(sources, "Remove " + name).click()
  await empty.waitFor()
  await button(sources, "Close sources").press("Escape")
  await composer.waitFor()
  await openSources.click()
  await empty.waitFor()
  assert.equal(await link(name).count(), 0)
  assert.equal((await readContract(pool, scope)).revision, 1)
  assert.deepEqual(external, [])
  assert.equal(context.pages().length, 1)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
