// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { decideClauseProposals } from "../../../src/server/clause-proposal-decisions.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { readClauseRationale, recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const wording = days => "The client pays each invoice within " + days + " days."

try {
  const [organisation] = await listOrganisations(pool, actorId)
  assert(organisation)
  const organisationId = organisation.id
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic payment project"))
  assert(await createContract(pool, scope, "Synthetic payment agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [clause] = draft.order
  let revision = 1
  async function save(target, text) {
    draft.clauses[target].content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: revision, draft })).status, "saved")
    revision += 1
  }
  const project = `${origin}/workspace/${organisationId}/projects/${scope.projectId}`
  const contract = project + "/contracts/" + scope.contractId
  const record = (reason, outcome = "keep", rest = {}) => recordClauseRationale(pool, scope, {
    id: randomUUID(), replaces: null, clause, revision, outcome, reason, sources: [], ...rest,
  })
  await save(clause, wording(14))

  // An accepted proposal records its reason against the save that applied it.
  const proposal = randomUUID()
  const from = wording(14).indexOf("14") + 1
  const proposed = "The client asked for a longer period."
  assert.equal((await recordClauseProposal(pool, scope, { id: proposal, clause, revision, range: { from, to: from + 2 },
    original: "14", replacement: "30", reason: proposed, expectedEffect: "Later payment.", scenario: "", sources: [] })).status, "saved")
  const decided = await decideClauseProposals(pool, scope, { batchId: randomUUID(), revision, choices: [{ id: proposal, status: "accepted" }] })
  assert.equal(decided.status, "saved")
  const applied = await readContract(pool, scope)
  revision = applied.revision
  assert.equal(revision, 3)
  assert.equal(applied.draft.clauses[clause].content[0].content[0].text, wording(30))
  const accepted = await readClauseRationale(pool, scope, { clause, revision })
  assert.equal(accepted.missing, null)
  assert.deepEqual(accepted.entries.map(entry => [entry.outcome, entry.reason, entry.revision, entry.origin?.number]),
    [["change", proposed, 3, 1]])

  const declined = "The team declined a fixed late fee."
  const withdrawn = "This entry is later superseded."
  const superseding = "The earlier decision no longer applies."
  assert.equal(await record(declined, "declined"), "saved")
  const original = randomUUID()
  assert.equal(await record(withdrawn, "keep", { id: original }), "saved")
  assert.equal(await record(superseding, "superseded", { replaces: original }), "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision, name: "Agreed payment terms" })
  assert(snapshot)

  const page = await browser.newPage()
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  const version = contract + "/versions/" + snapshot.id
  async function download(path) {
    const response = await page.request.get(path)
    assert.equal(response.status(), 200, path)
    return response
  }
  const report = await (await download(version + "/rationale")).text()
  const section = report.split(/^## Clause /m).find(part => part.includes(wording(30)))
  assert(section.includes("### Recommendation declined") && section.includes(declined) && section.includes(proposed))
  assert.match(section, /[^\n]+ · \d{4}-\d\d-\d\dT[\d:.]+Z · \[Revision 3\]/)
  assert(!report.includes(withdrawn) && !report.includes(superseding))
  assert(report.includes("No current rationale recorded."))

  // Rationale is internal, so documents and files meant for others leave it out.
  const file = join(tmpdir(), randomUUID() + ".docx")
  await writeFile(file, await (await download(version + "/print/word")).body())
  let word
  try {
    word = execFileSync("unzip", ["-p", file], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  } finally {
    await rm(file)
  }
  const print = await (await download(version + "/print/content")).text()
  await page.goto(contract + "?revision=3&clause=" + clause)
  await page.getByTestId("canvas").getByText(wording(30), { exact: true }).waitFor()
  const fixed = await page.locator("body").innerText()
  for (const [name, text] of Object.entries({ word, print, fixed })) {
    assert(text.includes("within 30 days"), name)
    for (const reason of [proposed, declined, withdrawn, superseding]) assert(!text.includes(reason), name)
  }

  // Long histories open newest first and continue on older pages.
  for (let number = 1; number <= 30; number++) assert.equal(await record("Kept after meeting " + number + "."), "saved")
  await page.goto(contract + "/rationale?clause=" + clause)
  const reasons = page.locator("li.clause-note > p.clause-note-body")
  assert.deepEqual(await reasons.allInnerTexts(), Array.from({ length: 30 }, (_, index) => `Kept after meeting ${30 - index}.`))
  const history = page.getByRole("navigation", { name: "Rationale pages", exact: true })
  await history.getByRole("link", { name: "Older entries", exact: true }).click()
  await reasons.filter({ hasText: superseding }).waitFor()
  assert.deepEqual(await reasons.allInnerTexts(), [superseding, withdrawn, declined, proposed])
  await history.getByRole("link", { name: "Newest entries", exact: true }).click()
  await reasons.filter({ hasText: "Kept after meeting 30." }).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
