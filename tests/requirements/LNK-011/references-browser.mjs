// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { confirmContractReference, linkContractClause, listContractReferences, listReferenceContracts,
  readReferenceDestination } from "../../../src/server/contract-references.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, duplicateContractSnapshot, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseInsert, chooseInsertCommands } from "../../browser/contract-page.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { createInvitationLink, registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })

// Clauses are [title, wording, index of the parent clause].
function build(clauses) {
  const order = clauses.map(() => "clause-" + randomUUID())
  return { order, clauses: Object.fromEntries(clauses.map(([title, wording, parent], index) => [order[index], {
    type: "doc", attrs: { title, ...(parent !== undefined && { parent: order[parent] }) }, content: [paragraph(wording)],
  }])) }
}

async function store(scope, title, draft) {
  assert(await createContract(pool, scope, title))
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).revision, 2)
}

async function savedAfter(scope, revision) {
  for (let attempt = 0; attempt < 75; attempt++) {
    const contract = await readContract(pool, scope)
    if (contract.revision > revision) return contract
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.fail(`Revision ${revision} was not replaced`)
}

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const colleague = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  for (const page of [owner, colleague]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const organisationId = new URL(workspace).pathname.split("/")[2]
  const project = async name => {
    const scope = { organisationId, actorId, projectId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, name))
    return scope
  }
  const framework = await project("Framework terms")
  const orders = await project("Confidential orders")
  const msa = { ...framework, contractId: randomUUID() }
  const sow = { ...orders, contractId: randomUUID() }
  const msaDraft = build([["Definitions", "Defined terms."], ["Services", "The services."], ["Fees", "The fees."],
    ["Liability", "Limits on liability."], ["Cap", "Liability is capped at the fees paid.", 3], ["Exclusions", "Excluded losses.", 3]])
  const cap = msaDraft.order[4]
  await store(msa, "Master agreement", msaDraft)
  await store(sow, "SOW 1 secret title", build([["Scope", "The scope."], ["Terms", "General terms."], ["Limits", "Liability follows ", 1]]))
  const href = scope => `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`
  const canvas = page => page.getByTestId("canvas")

  // Insert the link through the command menu.
  await owner.goto(href(sow))
  await canvas(owner).getByText("Liability follows", { exact: false }).click()
  await owner.keyboard.press("End")
  await chooseInsertCommands(owner)
  await owner.getByLabel("Search insertion commands").fill("contract-reference")
  await owner.keyboard.press("Enter")
  const picker = owner.getByRole("dialog", { name: "Link to a clause in another contract", exact: true })
  await picker.getByLabel("Contract", { exact: true }).selectOption({ label: "Master agreement" })
  assert.equal(await picker.getByLabel("Contract", { exact: true }).getByRole("option", { name: "SOW 1 secret title" }).count(), 0)
  await picker.getByLabel("Clause", { exact: true }).selectOption(cap)
  assert.equal(await picker.getByLabel("Wording in this contract").inputValue(), "clause 4.1 of Master agreement")
  await button(picker, "Insert link").click()
  const link = canvas(owner).locator("[data-contract-reference]")
  await link.waitFor()
  assert.equal(await link.innerText(), "clause 4.1 of Master agreement")
  const outgoing = page => page.getByRole("region", { name: "To other contracts", exact: true })
  await outgoing(owner).getByText("Master agreement · Framework terms", { exact: true }).waitFor()
  await outgoing(owner).getByRole("link").hover()
  await canvas(owner).locator("[data-contract-reference].marked-passage").waitFor()
  const stored = await savedAfter(sow, 2)
  assert(JSON.stringify(stored.draft).includes("clause 4.1 of Master agreement"))
  assert(!JSON.stringify(stored.draft).includes(msa.contractId), "The draft must not hold the destination")
  const linkId = (await listContractReferences(pool, sow)).outgoing[0].id

  // A colleague can edit the framework project only.
  await owner.goto(`${workspace}/projects/${framework.projectId}/people`)
  const invited = { email: "framework-editor@example.test", name: "Framework editor", role: "editor", password }
  await registerColleague(owner, colleague, invited)
  await enrolFirstSession(colleague, { origin, ...invited })
  const person = (await listProjectAccess(pool, framework)).find(item => item.email === invited.email)
  assert(person)
  const limited = scope => ({ ...scope, actorId: person.id })
  assert.deepEqual(await listContractReferences(pool, limited(msa)), { outgoing: [], incoming: [] })
  assert.equal(await listContractReferences(pool, limited(sow)), null)
  assert.deepEqual(await listReferenceContracts(pool, limited(msa)), [])
  assert.equal(await readReferenceDestination(pool, limited(msa), sow), null)
  const secretClause = stored.draft.order[2]
  assert.equal(await linkContractClause(pool, limited(msa), { id: randomUUID(), projectId: sow.projectId, contractId: sow.contractId,
    revision: stored.revision, clause: secretClause, relationship: "cross-reference", wording: "a link" }), false)
  assert.equal(await linkContractClause(pool, limited(sow), { id: randomUUID(), projectId: msa.projectId, contractId: msa.contractId,
    revision: 2, clause: cap, relationship: "cross-reference", wording: "a link" }), false)
  assert.equal(await confirmContractReference(pool, limited(sow), { id: linkId, revision: 2, wording: "clause 4.1 of Master agreement" }), false)

  const outline = page => page.getByRole("navigation", { name: "Document outline", exact: true })
  const impact = page => page.locator(".clause-impact")
  const secrets = /SOW 1|secret|Confidential orders|Liability follows/
  await colleague.goto(href(msa))
  await outline(colleague).getByRole("button", { name: /Cap$/ }).click()
  await impact(colleague).getByText("Affected clauses (0)", { exact: true }).click()
  await colleague.getByText("No explicit references point to this clause.", { exact: true }).waitFor()
  assert.doesNotMatch(await colleague.locator("body").innerText(), secrets)
  const response = await colleague.request.get(href(msa) + "/references")
  assert.equal(response.headers()["cache-control"], "private, no-store")
  assert.deepEqual(await response.json(), { outgoing: [], incoming: [] })
  assert.equal((await colleague.request.get(href(sow) + "/references")).status(), 404)

  // The owner sees the statement of work in the impact list and in the move review.
  await owner.goto(href(msa))
  await outline(owner).getByRole("button", { name: /Cap$/ }).click()
  await impact(owner).getByText("Affected clauses (1)", { exact: true }).click()
  const incoming = impact(owner).getByRole("region", { name: "From other contracts", exact: true })
  await incoming.getByText("SOW 1 secret title · Confidential orders", { exact: true }).waitFor()
  await incoming.getByText("Clause 2.1 · Limits", { exact: true }).waitFor()
  await incoming.getByRole("link").hover()
  await canvas(owner).locator(`[data-clause="${cap}"].marked-passage`).waitFor()
  await button(outline(owner), "Move selected clause down").click()
  const review = owner.getByRole("dialog", { name: "Review renumbered references" })
  await review.getByText("SOW 1 secret title · Confidential orders", { exact: true }).waitFor()
  await button(review, "Move clause").click()
  await savedAfter(msa, 2)
  assert.equal((await readContract(pool, msa)).revision, 3)
  assert.equal((await readContract(pool, sow)).revision, stored.revision, "A move must not write to the referring contract")

  // The statement of work shows the new number and a review mark until an editor confirms it.
  await owner.goto(href(sow))
  const current = canvas(owner).locator(".contract-reference-current")
  await current.waitFor()
  assert.match(await current.innerText(), /clause 4\.2 of Master agreement$/)
  if (process.env.CROSSCLAUSE_SCREENSHOTS) await owner.screenshot({ path: process.env.CROSSCLAUSE_SCREENSHOTS + "/review.png" })
  await outline(owner).getByRole("button", { name: /Scope$/ }).click()
  await current.click()
  await owner.locator(`[data-contract-target="${linkId}"]:focus`).waitFor()
  await outgoing(owner).getByText("Now clause 4.2, was clause 4.1.", { exact: true }).waitFor()
  if (process.env.CROSSCLAUSE_SCREENSHOTS) await owner.screenshot({ path: process.env.CROSSCLAUSE_SCREENSHOTS + "/inspector.png" })
  const preview = await (await owner.request.get(`${href(sow)}/preview?revision=${stored.revision}`)).text()
  assert.match(preview, /clause 4\.1 of Master agreement/)
  assert.doesNotMatch(preview, /clause 4\.2/)

  // A reader of both projects sees the destination without a review mark.
  const viewer = { email: "both-reader@example.test", name: "Contract reader", role: "reader", password }
  const viewerPage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  viewerPage.setDefaultTimeout(7500)
  await owner.goto(`${workspace}/projects/${orders.projectId}/people`)
  await registerColleague(owner, viewerPage, viewer)
  const viewerId = (await listProjectAccess(pool, orders)).find(item => item.email === viewer.email).id
  const viewed = scope => ({ ...scope, actorId: viewerId })
  assert.deepEqual((await listContractReferences(pool, viewed(sow))).outgoing, [{ id: linkId, available: false }])
  await enrolFirstSession(viewerPage, { origin, ...viewer })
  await viewerPage.goto(`${href(sow)}?clause=${secretClause}`)
  await viewerPage.getByText("The linked contract is not available to you.", { exact: true }).waitFor({ state: "attached" })
  assert.doesNotMatch(await viewerPage.locator("body").innerText(), /Framework terms|4\.2|Needs review/)
  await owner.goto(`${workspace}/projects/${framework.projectId}/people`)
  await viewerPage.goto(await createInvitationLink(owner, viewer))
  await button(viewerPage, "Accept invitation").click()
  await viewerPage.waitForURL(`${workspace}/projects/${framework.projectId}`)
  const [open] = (await listContractReferences(pool, viewed(sow))).outgoing
  assert.deepEqual([open.number, open.confirmedNumber, open.confirmedWording, open.changes], ["4.2", null, null, []])
  await viewerPage.goto(`${href(sow)}?clause=${secretClause}`)
  await canvas(viewerPage).locator("[data-contract-reference]").waitFor()
  assert.equal(await canvas(viewerPage).locator(".contract-reference-current").count(), 0)

  await owner.goto(href(sow))
  await current.click()
  await button(outgoing(owner), "Confirm and update wording").click()
  await current.waitFor({ state: "detached" })
  assert.equal(await link.innerText(), "clause 4.2 of Master agreement")
  assert((await listContractReferences(pool, sow)).outgoing[0].changes.length === 0)
  assert(JSON.stringify((await readContract(pool, sow)).draft).includes("clause 4.2 of Master agreement"))

  // The wording is an ordinary text variable. A copied contract keeps it and does not inherit the link.
  await outline(owner).getByRole("button", { name: /Scope$/ }).click()
  await chooseInsert(owner, "Text variable")
  const variables = owner.getByRole("dialog", { name: "Insert text variable", exact: true })
  assert.equal(await variables.getByRole("option", { name: "clause 4.2 of Master agreement", exact: true }).count(), 1)
  await owner.keyboard.press("Escape")
  const snapshot = await nameContractSnapshot(pool, sow, { id: randomUUID(), name: "Signed", revision: (await readContract(pool, sow)).revision })
  const copy = { ...orders, contractId: randomUUID() }
  assert(await duplicateContractSnapshot(pool, sow, { snapshotId: snapshot.id, copyId: copy.contractId, title: "SOW 2" }))
  assert.deepEqual(await listContractReferences(pool, copy), { outgoing: [], incoming: [] })
  assert(JSON.stringify((await readContract(pool, copy)).draft).includes("clause 4.2 of Master agreement"))

  // A failed check is reported in the inspector and in the move review.
  await owner.route("**/references", route => route.abort())
  await owner.goto(href(msa))
  await owner.getByText("Could not check references to and from other contracts.", { exact: false }).waitFor()
  await outline(owner).getByRole("button", { name: /Services$/ }).click()
  await button(outline(owner), "Move selected clause down").click()
  await review.getByRole("alert").getByText(/^Could not check references from other contracts/).waitFor()
  await button(review, "Cancel").click()
  await owner.unroute("**/references")

  // Removing the destination cannot be confirmed away.
  const latest = await readContract(pool, msa)
  const without = { order: latest.draft.order.filter(id => id !== cap), clauses: { ...latest.draft.clauses } }
  delete without.clauses[cap]
  assert.equal((await saveContract(pool, msa, { base: latest.revision, requestId: randomUUID(), draft: without })).status, "saved")
  assert.equal(await confirmContractReference(pool, sow, { id: linkId, revision: latest.revision + 1,
    wording: "clause 4.2 of Master agreement" }), false)
  assert.deepEqual((await listContractReferences(pool, sow)).outgoing[0].changes, ["removed"])
  await owner.goto(href(msa))
  await owner.getByRole("region", { name: "Other contracts refer to clauses removed from this one", exact: true })
    .getByText("Clause 2.1 · Limits", { exact: true }).waitFor()

  // Access to both projects adds the referring contract. Revoking it removes the contribution on the next request.
  await owner.goto(`${workspace}/projects/${orders.projectId}/people`)
  await colleague.goto(await createInvitationLink(owner, invited))
  await button(colleague, "Accept invitation").click()
  await colleague.waitForURL(`${workspace}/projects/${orders.projectId}`)
  const visible = await listContractReferences(pool, limited(msa))
  assert.equal(visible.incoming.length, 1)
  assert.equal(visible.incoming[0].contract, "SOW 1 secret title")
  const granted = (await listProjectAccess(pool, orders)).find(item => item.id === person.id)
  assert(await revokeProjectAccess(pool, orders, person.id, granted.grantVersion))
  assert.deepEqual(await listContractReferences(pool, limited(msa)), { outgoing: [], incoming: [] })
  await colleague.goto(href(msa))
  await colleague.getByText("Affected clauses (0)", { exact: true }).waitFor()
  assert.doesNotMatch(await colleague.locator("body").innerText(), /SOW 1|secret|Confidential orders|Limits$/m)

  // Someone who can edit the statement of work alone keeps its wording and learns nothing about the destination.
  await owner.goto(`${workspace}/projects/${orders.projectId}/people`)
  await colleague.goto(await createInvitationLink(owner, invited))
  await button(colleague, "Accept invitation").click()
  await colleague.waitForURL(`${workspace}/projects/${orders.projectId}`)
  const own = (await listProjectAccess(pool, framework)).find(item => item.id === person.id)
  assert(await revokeProjectAccess(pool, framework, person.id, own.grantVersion))
  assert.deepEqual((await listContractReferences(pool, limited(sow))).outgoing, [{ id: linkId, available: false }])
  assert.equal(await readReferenceDestination(pool, limited(sow), msa), null)
  assert((await listReferenceContracts(pool, limited(sow))).every(item => item.contractId !== msa.contractId))
} finally {
  await browser.close()
  await pool.end()
}
