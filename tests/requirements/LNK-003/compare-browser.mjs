// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { setContractTag } from "../../../src/server/contract-tags.ts"
import { approveSnapshot, returnSnapshotForRevision, submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { changeContractDraftingBrief, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { searchWorkspace } from "../../../src/server/workspace-search.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { parseClauseSource, readClauseComparison } from "../../../src/server/clause-comparison.ts"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const label = (title, contract) => `Compare ${title} from ${contract}, revision 2`

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]

  const input = [
    { project: "Delivery project", contract: "Consulting agreement", heading: "Invoice timing",
      code: "EW", law: "England and Wales", text: "Payment deadline is 30 days after invoice receipt." },
    { project: "Renewals project", contract: "Support agreement", heading: "When payment is due",
      code: "SC", law: "Scotland", text: "Payment deadline is 14 days after written acceptance." },
    { project: "Named law project", contract: "Named law agreement", heading: "Invoicing with named law",
      code: "other", law: "New York", starter: "msa", text: "Payment deadline is 10 days after inspection." },
    { project: "No law project", contract: "Agreement with no law", heading: "Invoicing with no law selected",
      code: null, law: null, starter: "nda", text: "Payment deadline is 21 days after delivery." },
  ]
  const cases = []
  for (const fixture of input) {
    const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, fixture.project))
    const choice = fixture.code ? { code: fixture.code, customName: fixture.code === "other" ? fixture.law : null } : null
    assert(await createContract(pool, scope, fixture.contract, { id: fixture.starter ?? "sow", version: 1 }, choice))
    const { draft } = await readContract(pool, scope)
    const [clause, link] = draft.order
    for (const id of draft.order) {
      draft.clauses[id].content = [{ type: "paragraph", content: [{ type: "text", text: "The parties agreed the synthetic wording for this section." }] }]
    }
    draft.clauses[clause].attrs.originalTitle = draft.clauses[clause].attrs.title
    draft.clauses[clause].attrs.title = fixture.heading
    draft.clauses[clause].content = [
      { type: "paragraph", content: [{ type: "text", text: fixture.text, marks: [{ type: "bold" }] }] },
      { type: "orderedList", attrs: { start: 5, type: "A" }, content: [{ type: "listItem", content: [{
        type: "paragraph", content: [
          { type: "reference", attrs: { target: link, wording: "See the related terms" } },
          { type: "footnote", attrs: { text: "Proof of notice belongs with the transaction." } },
        ],
      }] }] },
    ]
    const finance = draft.order.find(id => ["Fees and payment", "Fees and expenses"].includes(draft.clauses[id].attrs.title))
    if (finance) {
      draft.clauses[finance].attrs.originalTitle = draft.clauses[finance].attrs.title
      draft.clauses[finance].attrs.title = fixture.project + " billing arrangements"
      draft.clauses[finance].content = [{ type: "paragraph", content: [{ type: "text", text: "The remittance window starts when the invoice arrives." }] }]
    } else {
      draft.clauses[clause].content.push({ type: "paragraph", content: [{ type: "text", text: "The parties mentioned a remittance window here." }] })
    }
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
    const projectUrl = workspace + "/projects/" + scope.projectId
    cases.push({ ...fixture, scope, projectUrl, clause, finance, draft })
  }

  const [delivery, renewals] = cases
  for (const fixture of [delivery, renewals]) assert(await setContractTag(pool, fixture.scope, "Fees and invoicing", true))
  await owner.goto(workspace + "/search?project=" + delivery.scope.projectId)
  const projectFilter = owner.getByLabel("Project", { exact: true })
  assert.equal(await projectFilter.inputValue(), delivery.scope.projectId)
  const starter = owner.getByLabel("Source starter", { exact: true })
  const phrase = owner.getByLabel("Words or quoted phrase", { exact: true })
  await phrase.fill('"payment deadline"')
  await starter.selectOption("sow")
  const search = owner.getByRole("button", { name: "Search", exact: true })
  await search.click()
  const starterMatches = owner.getByRole("region", { name: "Clauses", exact: true })
  await starterMatches.getByText(delivery.heading, { exact: true }).waitFor()
  assert.equal(await starterMatches.getByText(renewals.heading, { exact: true }).count(), 0)
  await projectFilter.selectOption("")
  await search.click()
  await starterMatches.getByText(renewals.heading, { exact: true }).waitFor()
  assert.equal(await starterMatches.getByText(/Bundled starter · Version 1/).count(), 2)
  assert.equal(await starterMatches.getByRole("checkbox").count(), 2)
  assert.equal(await starter.inputValue(), "sow")

  await phrase.fill(renewals.contract)
  await search.click()
  const starterContract = owner.getByRole("region", { name: "Contracts", exact: true }).getByRole("link", { name: /Support agreement/ })
  await starterContract.waitFor()
  assert.equal(await starterContract.getAttribute("href"), new URL(renewals.projectUrl).pathname + `/contracts/${renewals.scope.contractId}?revision=2`)
  assert.equal(await starter.inputValue(), "sow")

  await starter.selectOption("")
  const purpose = owner.getByLabel("Clause purpose", { exact: true })
  await phrase.fill('"remittance window"')
  await purpose.selectOption("payment")
  await search.click()
  for (const fixture of cases.slice(0, 3)) {
    const classified = starterMatches.getByRole("link", { name: new RegExp(fixture.project + " billing arrangements") })
    await classified.waitFor()
    const href = new URL(await classified.getAttribute("href"), origin)
    assert.equal(href.searchParams.get("clause"), fixture.finance)
    assert.equal(href.searchParams.get("revision"), "2")
  }
  assert.equal(await starterMatches.getByText(/^.*Catalogue section · Fees and payment/).count(), 2)
  assert.equal(await starterMatches.getByRole("checkbox").count(), 3)
  assert.equal(await starterMatches.getByText(cases[3].heading, { exact: true }).count(), 0)
  assert.equal(await purpose.inputValue(), "payment")
  assert.equal(await phrase.inputValue(), '"remittance window"')
  await purpose.selectOption("acceptance")
  await search.click()
  await owner.getByText("You can also remove a filter to broaden the search.", { exact: true }).waitFor()
  await purpose.selectOption("")
  await phrase.fill('"payment deadline"')
  const contractTag = owner.getByLabel("Contract tag", { exact: true })
  await contractTag.fill("Fees and invoicing")
  const start = owner.getByLabel("From date (UTC)", { exact: true })
  const end = owner.getByLabel("To date (UTC)", { exact: true })
  await search.click()
  await starterMatches.getByText(delivery.heading, { exact: true }).waitFor()
  await starterMatches.getByText(renewals.heading, { exact: true }).waitFor()
  await end.fill("2000-01-01")
  await search.click()
  await starterMatches.waitFor({ state: "hidden" })
  await owner.getByText("You can also remove a filter to broaden the search.", { exact: true }).waitFor()
  const dates = (await Promise.all([delivery, renewals].map(async fixture =>
    (await readContract(pool, fixture.scope, 2)).savedAt.toISOString().slice(0, 10)))).sort()
  await start.fill(dates[0])
  await end.fill(dates[1])
  await search.click()
  const first = owner.getByRole("checkbox", { name: label(delivery.heading, delivery.contract), exact: true })
  const second = owner.getByRole("checkbox", { name: label(renewals.heading, renewals.contract), exact: true })
  await first.check()
  assert.equal(await owner.getByRole("region", { name: "Clauses", exact: true }).getByRole("checkbox").count(), 2)
  const compare = owner.getByRole("link", { name: "Compare selected clauses", exact: true })
  assert.equal(await compare.count(), 0)
  await second.check()

  delivery.draft.clauses[delivery.clause].content[0].content[0].text = "The newer working draft changes the deadline to 45 days."
  assert.equal((await saveContract(pool, delivery.scope, { requestId: randomUUID(), base: 2, draft: delivery.draft },
    { kind: "law", value: { code: "NI", customName: null } })).status, "saved")
  const searchUrl = owner.url()
  assert.equal(await owner.locator(`[id="${await compare.getAttribute("aria-describedby")}"]`).textContent(), "Opens in a new tab.")
  const opening = owner.waitForEvent("popup")
  await compare.press("Enter")
  const selectedTab = await opening
  selectedTab.setDefaultTimeout(7500)
  await selectedTab.getByRole("heading", { name: "Compare clauses", exact: true }).waitFor()
  const comparison = selectedTab.url()
  assert.equal(new URL(comparison).searchParams.has("query"), false)
  for (const source of [delivery, renewals]) {
    const card = selectedTab.getByRole("region", { name: "1. " + source.heading, exact: true })
    assert.equal(await card.locator(".passage strong").textContent(), source.text)
    await card.locator("mark").getByText(source === delivery ? "30" : "14", { exact: true }).waitFor()
    const marked = await card.locator("mark").allTextContents()
    for (const word of source === delivery ? ["invoice", "receipt"] : ["written", "acceptance"]) assert(marked.includes(word))
    assert(marked.every(text => !text.includes("Payment deadline")))
    await card.getByText("Unsubmitted", { exact: true }).waitFor()
    await card.getByText(source.project + " · " + source.contract, { exact: true }).waitFor()
    await card.getByText("Revision 2 · " + source.law, { exact: true }).waitFor()
    await card.locator('ol[start="5"][type="A"]').getByText("See the related terms", { exact: true }).waitFor()
    await card.getByText(/Proof of notice belongs with the transaction/).waitFor()
    const sourcePath = new URL(source.projectUrl).pathname + `/contracts/${source.scope.contractId}?revision=2&clause=${source.clause}`
    assert.equal(await card.getByRole("link", { name: "Open source revision", exact: true }).getAttribute("href"), sourcePath)
  }
  assert.equal(await selectedTab.getByText(/Northern Ireland|45 days/).count(), 0)
  await selectedTab.setViewportSize({ width: 375, height: 812 })
  const [leftCard, rightCard] = await selectedTab.getByRole("region").all()
  const [leftBounds, rightBounds] = await Promise.all([leftCard.boundingBox(), rightCard.boundingBox()])
  assert(rightBounds.y >= leftBounds.y + leftBounds.height)
  await selectedTab.close()
  await owner.bringToFront()
  assert.equal(owner.url(), searchUrl)
  assert.equal(await phrase.inputValue(), '"payment deadline"')
  assert.equal(await contractTag.inputValue(), "Fees and invoicing")
  assert.deepEqual([await start.inputValue(), await end.inputValue()], dates)
  assert(await first.isChecked() && await second.isChecked())

  await owner.goto(workspace + "/search")
  const governingLaw = owner.getByLabel("Governing law", { exact: true })
  const words = owner.getByLabel("Words or quoted phrase", { exact: true })
  const submitSearch = owner.getByRole("button", { name: "Search", exact: true })
  const clauses = owner.getByRole("region", { name: "Clauses", exact: true })
  const tag = owner.getByLabel("Contract tag", { exact: true })
  const renewalTag = "Renewal review"
  assert(await setContractTag(pool, renewals.scope, renewalTag, true))
  assert(await setContractTag(pool, cases[2].scope, `${renewalTag} backlog`, true))
  await words.fill('"payment deadline"')
  await tag.fill(" RENEWAL REVIEW ")
  await submitSearch.click()
  await clauses.getByText(renewals.heading, { exact: true }).waitFor()
  assert.equal(await clauses.getByRole("checkbox").count(), 1)
  assert.equal(await tag.inputValue(), " RENEWAL REVIEW ")
  await governingLaw.selectOption("SC")
  await submitSearch.click()
  await clauses.getByText(renewals.heading, { exact: true }).waitFor()
  assert(await setContractTag(pool, renewals.scope, renewalTag, false))
  await submitSearch.click()
  await owner.getByText("You can also remove a filter to broaden the search.", { exact: true }).waitFor()
  assert.equal(await clauses.getByText(renewals.heading, { exact: true }).count(), 0)
  assert(await setContractTag(pool, renewals.scope, renewalTag, true))
  await tag.fill("")
  const lawCases = [
    ["SC", null, renewals.heading],
    ["other", "new york", cases[2].heading],
    ["unset", null, cases[3].heading],
  ]
  await words.fill('"payment deadline"')
  for (const [law, name, heading] of lawCases) {
    await governingLaw.selectOption(law)
    if (name) await owner.getByLabel("Name of governing law", { exact: true }).fill(name)
    await submitSearch.click()
    await clauses.getByText(heading, { exact: true }).waitFor()
    assert.equal(await clauses.getByRole("checkbox").count(), 1)
  }
  await governingLaw.selectOption("other")
  await owner.getByLabel("Name of governing law", { exact: true }).fill(" ")
  await submitSearch.click()
  await owner.getByRole("alert").getByText("Choose a governing law or enter its full name.", { exact: true }).waitFor()

  await governingLaw.selectOption("")
  const approval = owner.getByLabel("Internal review status", { exact: true })
  const reviewed = await nameContractSnapshot(pool, renewals.scope, { id: randomUUID(), revision: 2, name: "Accepted renewal" })
  assert(reviewed && await submitSnapshotForReview(pool, renewals.scope, reviewed.id))
  await approval.selectOption("pending")
  await submitSearch.click()
  await clauses.getByText(/Awaiting review/).waitFor()
  assert.equal(await clauses.getByRole("checkbox").count(), 1)
  assert.equal(await approveSnapshot(pool, renewals.scope, reviewed.id, "The synthetic wording covers the agreed renewal."), "saved")
  await approval.selectOption("approved")
  await submitSearch.click()
  await clauses.getByText(/Approved internally/).waitFor()
  assert.equal(await approval.inputValue(), "approved")
  const approvalLink = clauses.getByRole("link", { name: /When payment is due/ })
  const pinned = new URL(await approvalLink.getAttribute("href"), origin)
  assert.equal(pinned.searchParams.get("revision"), "2")
  assert.equal(pinned.searchParams.get("clause"), renewals.clause)
  const newer = structuredClone(renewals.draft)
  newer.clauses[renewals.clause].content[0].content[0].text = "Payment deadline is 20 days after written acceptance."
  assert.equal((await saveContract(pool, renewals.scope, { requestId: randomUUID(), base: 2, draft: newer })).status, "saved")
  assert.equal((await readContract(pool, renewals.scope)).revision, 3)
  assert.deepEqual(await searchWorkspace(pool, renewals.scope, null, { text: "payment deadline", phrase: true }, null, "approved"), [])
  const refreshed = owner.waitForResponse(response => response.request().method() === "POST" &&
    new URL(response.url()).pathname.endsWith("/search"))
  await submitSearch.click()
  await refreshed
  await owner.getByText("No matches. Try different words or another project.", { exact: true }).waitFor().catch(async error => {
    const alert = await owner.getByRole("alert").allTextContents()
    const status = await owner.locator(".workspace-search-status").textContent()
    throw new Error(`The refreshed approved search did not become empty. Status ${status}. Errors ${alert.join(", ")}.`, { cause: error })
  })
  await approval.selectOption("unsubmitted")
  await submitSearch.click()
  await clauses.getByText(/20 days after written acceptance/).waitFor()

  const requested = await nameContractSnapshot(pool, delivery.scope, { id: randomUUID(), revision: 3, name: "Revised delivery" })
  assert(requested && await submitSnapshotForReview(pool, delivery.scope, requested.id))
  assert.equal(await returnSnapshotForRevision(pool, delivery.scope, requested.id, "Review the revised deadline."), "saved")
  await words.fill('"newer working draft"')
  await approval.selectOption("returned")
  await submitSearch.click()
  await clauses.getByText(/Returned for revision/).waitFor()

  for (const [fixture, role] of [[delivery, "Distributor"], [renewals, "Supplier"]]) {
    assert.equal((await changeContractDraftingBrief(pool, fixture.scope, {
      requestId: randomUUID(), base: 3, brief: { ourRole: role },
    })).revision, 4)
  }
  await words.fill('"payment deadline"')
  await governingLaw.selectOption("SC")
  await approval.selectOption("unsubmitted")
  const partyRole = owner.getByLabel("Our party’s role", { exact: true })
  await partyRole.fill(" SUPPLIER ")
  await submitSearch.click()
  await clauses.getByText(/Our role · Supplier/).waitFor()
  assert.equal(await clauses.getByRole("checkbox").count(), 1)
  const roleMatch = clauses.getByRole("link", { name: /When payment is due/ })
  assert.equal(new URL(await roleMatch.getAttribute("href"), origin).searchParams.get("revision"), "4")
  assert.equal(await partyRole.inputValue(), " SUPPLIER ")
  assert.equal((await changeContractDraftingBrief(pool, renewals.scope, {
    requestId: randomUUID(), base: 4, brief: { ourRole: "Sales agent" },
  })).revision, 5)
  await submitSearch.click()
  await owner.getByText("You can also remove a filter to broaden the search.", { exact: true }).waitFor()
  assert.equal(await roleMatch.count(), 0)

  const invitee = { email: "reader@example.test", name: "Comparison reader", role: "reader", password }
  await owner.goto(delivery.projectUrl + "/people")
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  const denied = await reader.request.get(comparison)
  assert.equal(denied.status(), 404)
  assert(!(await denied.text()).includes(renewals.text))
  await reader.goto(workspace + "/search")
  assert.equal(await reader.getByLabel("Internal review status", { exact: true }).count(), 0)
  assert.equal(await reader.getByLabel("Our party’s role", { exact: true }).count(), 0)
  const [readerGrant] = await listProjectAccess(pool, delivery.scope)
  const readerScope = { organisationId, actorId: readerGrant.id }
  const visibleQuery = { text: "newer working draft", phrase: true }
  assert.equal((await searchWorkspace(pool, readerScope, delivery.scope.projectId, visibleQuery)).length, 1)
  assert.deepEqual(await searchWorkspace(pool, readerScope, delivery.scope.projectId, visibleQuery, null, null, "Distributor"), [])
  await reader.getByLabel("Words or quoted phrase", { exact: true }).fill('"payment deadline"')
  await reader.getByLabel("Governing law", { exact: true }).selectOption("SC")
  await reader.getByRole("button", { name: "Search", exact: true }).click()
  await reader.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  assert.equal(await reader.getByText(renewals.heading, { exact: true }).count(), 0)
  await reader.getByLabel("Governing law", { exact: true }).selectOption("")
  const readerTag = reader.getByLabel("Contract tag", { exact: true })
  const readerWords = reader.getByLabel("Words or quoted phrase", { exact: true })
  const readerSubmit = reader.getByRole("button", { name: "Search", exact: true })
  assert(await setContractTag(pool, delivery.scope, "Delivery revision", true))
  await readerWords.fill('"newer working draft"')
  await readerTag.fill("delivery revision")
  await readerSubmit.click()
  await reader.getByRole("region", { name: "Clauses", exact: true }).getByText(delivery.heading, { exact: true }).waitFor()
  await readerWords.fill('"payment deadline"')
  await readerTag.fill(renewalTag)
  await readerSubmit.click()
  await reader.getByText("You can also remove a filter to broaden the search.", { exact: true }).waitFor()
  assert.equal(await reader.getByText(renewals.heading, { exact: true }).count(), 0)
  await readerTag.fill("")
  await reader.getByLabel("Source starter", { exact: true }).selectOption("sow")
  await readerSubmit.click()
  await reader.getByText("No matches. Try different words or another project.", { exact: true }).waitFor()
  assert.equal(await reader.getByText(renewals.heading, { exact: true }).count(), 0)

  await readerWords.fill('"remittance window"')
  await reader.getByLabel("Clause purpose", { exact: true }).selectOption("payment")
  await readerSubmit.click()
  const visiblePurpose = reader.getByRole("region", { name: "Clauses", exact: true })
  await visiblePurpose.getByText(delivery.project + " billing arrangements", { exact: true }).waitFor()
  assert.equal(await visiblePurpose.getByRole("checkbox").count(), 1)
  assert.equal(await visiblePurpose.getByText(renewals.project + " billing arrangements", { exact: true }).count(), 0)

  await owner.goto(comparison)
  const approvedSource = owner.getByRole("region", { name: "1. " + renewals.heading, exact: true })
  const draftSource = owner.getByRole("region", { name: "1. " + delivery.heading, exact: true })
  await approvedSource.getByText("Approved internally", { exact: true }).waitFor()
  await approvedSource.locator("mark").getByText("14", { exact: true }).waitFor()
  await draftSource.getByText("Unsubmitted", { exact: true }).waitFor()
  assert.equal(await owner.getByText("Returned for revision", { exact: true }).count(), 0)

  await owner.goto(renewals.projectUrl + "/people")
  await reader.goto(await createInvitationLink(owner, invitee))
  await reader.getByRole("button", { name: "Accept invitation", exact: true }).click()
  await reader.waitForURL(renewals.projectUrl)
  await reader.goto(comparison)
  await reader.getByRole("region", { name: "1. " + renewals.heading, exact: true }).locator("mark")
    .getByText("14", { exact: true }).waitFor()
  assert.equal(await reader.getByText("Approved internally", { exact: true }).count(), 0)
  assert.equal(await reader.getByText("Unsubmitted", { exact: true }).count(), 0)
  const selected = new URL(comparison).searchParams
  const sourceKeys = [parseClauseSource(selected.get("left")), parseClauseSource(selected.get("right"))]
  assert.deepEqual((await readClauseComparison(pool, readerScope, sourceKeys)).map(source => source.approval), [null, null])

  await owner.goto(origin + "/workspace")
  await owner.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await owner.getByRole("button", { name: "Apply language", exact: true }).click()
  await owner.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await owner.goto(comparison)
  await owner.getByRole("heading", { name: "Сравнение пунктов", exact: true }).waitFor()
  await approvedSource.getByText("Одобрено на внутренней проверке", { exact: true }).waitFor()
  await approvedSource.locator("mark").getByText("14", { exact: true }).waitFor()

  const malformed = new URL(comparison)
  malformed.searchParams.set("right", malformed.searchParams.get("left"))
  assert.equal((await owner.request.get(malformed.href)).status(), 404)
  assert.equal(await setProjectArchived(pool, renewals.scope, 1, true), "saved")
  assert.equal((await owner.request.get(comparison)).status(), 404)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
