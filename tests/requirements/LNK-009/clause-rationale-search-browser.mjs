// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readClauseRationale, recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { changeContractGoverningLaw, createContract, readContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const reason = "The parties agreed to retain the quartz beacon condition."
const earlierReason = "The first proposal used a maple lantern condition."
const phrase = '"quartz beacon"'
const group = page => page.getByRole("region", { name: "Clause rationale", exact: true })

async function search(page, query) {
  await page.getByLabel("Words or quoted phrase", { exact: true }).fill(query)
  await Promise.all([
    page.waitForResponse(item => item.request().method() === "POST" && Boolean(item.request().headers()["next-action"])),
    page.getByRole("button", { name: "Search", exact: true }).click(),
  ])
}

async function noMatch(page) {
  await page.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  assert.equal(await group(page).count(), 0)
}

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, reviewer, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: new URL(workspace).pathname.split("/")[2],
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Visible rationale project"))
  assert(await createContract(pool, scope, "Synthetic rationale agreement"))
  const original = await readContract(pool, scope)
  const [clause] = original.draft.order
  const earlier = randomUUID()
  const entry = randomUUID()
  const input = { clause, revision: original.revision, outcome: "keep", sources: [] }
  assert.equal(await recordClauseRationale(pool, scope, { ...input, id: earlier, replaces: null, reason: earlierReason }), "saved")
  assert.equal(await recordClauseRationale(pool, scope, { ...input, id: entry, replaces: earlier, reason }), "saved")
  assert.equal((await changeContractGoverningLaw(pool, scope, { base: 1, requestId: randomUUID(),
    law: { code: "EW", customName: null },
  })).status, "saved")

  const hidden = { ...scope, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, hidden, hidden.projectId, "Restricted rationale project"))
  assert(await createContract(pool, hidden, "Restricted rationale agreement"))
  const hiddenDraft = await readContract(pool, hidden)
  assert.equal(await recordClauseRationale(pool, hidden, { ...input, clause: hiddenDraft.draft.order[0],
    id: randomUUID(), replaces: null, reason: "A private quartz beacon term applies to this project.",
  }), "saved")

  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const searchHref = workspace + "/search"
  const history = contract + "/rationale?" + new URLSearchParams({ revision: "1", clause })
  const entryHref = history + "&entry=" + entry
  const reviewerInvite = { name: "Synthetic rationale reviewer", email: "rationale-reviewer@example.test", role: "reviewer", password }
  const readerInvite = { name: "Synthetic rationale reader", email: "rationale-reader@example.test", role: "reader", password }
  for (const [page, invitee] of [[reviewer, reviewerInvite], [reader, readerInvite]]) {
    await owner.goto(project + "/people")
    await registerColleague(owner, page, invitee)
    await enrolFirstSession(page, { origin, ...invitee })
  }

  await reviewer.goto(searchHref)
  await search(reviewer, '"maple lantern"')
  await noMatch(reviewer)
  await search(reviewer, phrase)
  await reviewer.getByText("1 match found.", { exact: true }).waitFor()
  const match = group(reviewer).getByRole("link", { name: /Synthetic rationale agreement/ })
  await match.getByText(/Revision 1/).waitFor()
  await match.getByText(/quartz beacon/).waitFor()
  assert.equal(new URL(await match.getAttribute("href"), origin).href, entryHref)
  await match.click()
  await reviewer.waitForURL(entryHref)
  await reviewer.getByText(reason, { exact: true }).waitFor()
  assert.equal(await reviewer.getByText(earlierReason, { exact: true }).count(), 0)
  await reviewer.getByRole("link", { name: "All rationale entries for this clause", exact: true }).click()
  await reviewer.waitForURL(history)
  await reviewer.getByText(earlierReason, { exact: true }).waitFor()
  assert.equal((await reviewer.request.get(entryHref.replace("revision=1", "revision=2"))).status(), 404)

  await reader.goto(searchHref)
  await search(reader, phrase)
  await noMatch(reader)
  assert.equal((await reader.request.get(entryHref)).status(), 404)

  await reviewer.goto(searchHref)
  const recorded = (await readClauseRationale(pool, scope, { clause, revision: 1, entryId: entry })).entries[0].recordedAt
  const nextDay = new Date(recorded.getTime() + 86_400_000).toISOString().slice(0, 10)
  const from = reviewer.getByLabel("From date (UTC)", { exact: true })
  await from.fill(nextDay)
  await search(reviewer, phrase)
  await noMatch(reviewer)
  await from.fill(recorded.toISOString().slice(0, 10))
  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  await search(reviewer, phrase)
  await noMatch(reviewer)
  await reviewer.getByRole("checkbox", { name: "Include archived projects", exact: true }).check()
  await search(reviewer, phrase)
  await group(reviewer).getByText(/Archived project/).waitFor()
  assert.equal((await reviewer.request.get(entryHref)).status(), 200)

  const archived = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, archived.version, false), "saved")
  const grant = (await listProjectAccess(pool, scope)).find(member => member.email === reviewerInvite.email)
  assert(grant)
  assert(await revokeProjectAccess(pool, scope, grant.id, grant.grantVersion))
  await search(reviewer, phrase)
  await noMatch(reviewer)
  assert.equal((await reviewer.request.get(entryHref)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
