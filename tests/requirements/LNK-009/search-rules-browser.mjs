// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { Pool } from "pg"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import {
  changeContractDraftingBrief, changeContractGoverningLaw, createContract, readContract, saveContract,
} from "../../../src/server/contracts.ts"
import { recordDraftingDecision } from "../../../src/server/drafting-decisions.ts"
import { changeOrganisationIsolation, readOrganisationIsolation } from "../../../src/server/organisation-isolation.ts"
import { createOrganisation } from "../../../src/server/organisations.ts"
import { searchOwnedOrganisations } from "../../../src/server/owned-workspace-search.ts"
import { createProjectFolder } from "../../../src/server/project-folders.ts"
import { createProjectTemplate } from "../../../src/server/project-templates.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readSnapshotIntegrity, recordIntegrityDecision } from "../../../src/server/snapshot-integrity.ts"
import { submitSnapshotForReview } from "../../../src/server/snapshot-review-requests.ts"
import { searchSavedRevision, searchWorkspace } from "../../../src/server/workspace-search.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const adminUrl = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
adminUrl.username = "postgres"
adminUrl.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: adminUrl.href })

try {
  const scope = { actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID, organisationId: randomUUID(),
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createOrganisation(pool, scope, "Search rules fixture"))
  assert(await createProject(pool, scope, scope.projectId, "Saffron project"))
  assert(await createProjectFolder(pool, scope, randomUUID(), null, "Saffron folder"))
  const client = randomUUID()
  assert(await createOrganisationClient(pool, scope, client, "Saffron client"))
  assert(await linkProjectClient(pool, scope, client))
  assert(await createProjectTemplate(pool, scope, randomUUID(), {
    name: "Saffron outline", purpose: "Start a saffron supply.", headings: ["Definitions"],
  }))
  assert(await createContract(pool, scope, "Saffron statement of work", { id: "sow", version: 1 }, { code: "EW", customName: null }))
  const find = (text, { project = null, law = null, approval = null, role = null, dates, tag = null, starter = null,
    purpose = null, definitions = false } = {}) => searchWorkspace(pool, scope, project, { text, phrase: true }, law, approval,
    role, false, dates, tag, starter, purpose, definitions)
  const kinds = hits => hits.map(hit => hit.kind).sort()

  // Records without a saved revision use their creation or publication day.
  const everything = ["client", "contract", "folder", "project", "template"]
  assert.deepEqual(kinds(await find("saffron")), everything)
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
  const around = await find("saffron", { dates: { start: day(-1), end: day(1) } })
  assert.deepEqual(kinds(around), everything)
  for (const { matchedDate } of around) {
    assert.deepEqual(kinds((await find("saffron", { dates: { start: matchedDate, end: matchedDate } }))
      .filter(hit => hit.matchedDate === matchedDate)), kinds(around.filter(hit => hit.matchedDate === matchedDate)))
  }
  for (const dates of [{ start: null, end: day(-2) }, { start: day(2), end: null }]) {
    assert.deepEqual(await find("saffron", { dates }), [])
  }
  // Contract filters leave the other record types out.
  for (const filter of [{ law: { code: "EW", customName: null } }, { approval: "unsubmitted" }, { starter: "sow" }]) {
    assert.deepEqual(kinds(await find("saffron", filter)), ["contract"])
  }

  const { draft } = await readContract(pool, scope)
  const [source, flagged] = draft.order
  const term = "clause-" + randomUUID()
  draft.order.push(term)
  draft.clauses[term] = { type: "doc", attrs: { title: "Collection Window" },
    content: [{ type: "paragraph", content: [{ type: "text", text: "The indigo ferry sets the collection window." }] }] }
  draft.clauses[source].content = [{ type: "paragraph", content: [
    { type: "text", text: "Deliver within the " }, { type: "reference", attrs: { target: term, relationship: "definition" } },
  ] }]
  draft.clauses[flagged].content = [{ type: "paragraph", content: [{ type: "text", text: "Store the cobalt drum indoors." }] }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)

  const label = `within the clause ${draft.order.indexOf(term) + 1}`
  assert.deepEqual((await searchSavedRevision(pool, scope, 2, { text: label, phrase: true })).map(hit => hit.clause), [source])

  const question = await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: flagged, reason: "client",
    body: "Ask who owns the container.", range: { from: 1, to: "Store the cobalt drum".length + 1 } })
  assert(question)
  assert.equal(await recordClauseRationale(pool, scope, { id: randomUUID(), clause: source, revision: 2, outcome: "keep",
    sources: [], replaces: null, reason: "The amber tide decides delivery." }), "saved")
  assert.equal(await recordDraftingDecision(pool, scope, { id: randomUUID(), replaces: null, revision: 2,
    question: "scope-exclusions", state: "answered", body: "The amber tide is outside scope." }), "saved")
  assert.deepEqual(kinds(await find("amber tide")), ["decision", "rationale"])
  const { version } = await readOrganisationIsolation(pool, scope)
  assert.equal(await changeOrganisationIsolation(pool, scope, version, false), "saved")
  const combined = async text => {
    const state = await searchOwnedOrganisations(pool, scope, new Set([scope.organisationId]), { text, phrase: true }, true, async () => true)
    assert(state.groups)
    return kinds(state.groups.flatMap(group => group.hits))
  }
  assert.deepEqual(await combined("amber tide"), [])
  assert.deepEqual(await combined("cobalt drum"), ["clause"])

  // A removed clause leaves its question searchable, and only the current revision stays indexed.
  draft.order = draft.order.filter(id => id !== flagged)
  delete draft.clauses[flagged]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).revision, 3)
  const [left, ...others] = await find("cobalt drum")
  assert.deepEqual([left.kind, left.noteId, left.revision, others.length], ["question", question.id, 2, 0])
  const indexed = await admin.query("SELECT DISTINCT revision FROM crossclause.contract_clause_search WHERE contract_id = $1",
    [scope.contractId])
  assert.deepEqual(indexed.rows, [{ revision: 3 }])

  // Linked definitions follow the same contract filters as clauses.
  assert.equal((await changeContractDraftingBrief(pool, scope, { requestId: randomUUID(), base: 3, brief: { ourRole: "Supplier" } })).revision, 4)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 4, name: "Collection review" })
  assert(snapshot && await submitSnapshotForReview(pool, scope, snapshot.id))

  // Wording proposals and finding decisions stay in their own lists.
  assert.equal((await recordClauseProposal(pool, scope, {
    id: randomUUID(), clause: term, revision: 4, range: { from: 5, to: 11 }, original: "indigo", replacement: "scarlet anchor",
    reason: "A scarlet anchor suits the port.", expectedEffect: "Collection moves.", scenario: "", sources: [],
  })).status, "saved")
  const { findings: [finding] } = await readSnapshotIntegrity(pool, scope, snapshot.id)
  assert.equal(await recordIntegrityDecision(pool, scope, { id: randomUUID(), snapshotId: snapshot.id, finding: finding.id,
    replaces: null, outcome: "dismissed", reason: "The scarlet anchor explains this." }), "saved")
  assert.deepEqual(await find("scarlet anchor"), [])

  const definition = filter => find("indigo ferry", { definitions: true, ...filter }).then(kinds)
  for (const [match, miss] of [
    [{ law: { code: "EW", customName: null } }, { law: { code: "SC", customName: null } }],
    [{ approval: "pending" }, { approval: "approved" }],
    [{ role: "supplier" }, { role: "Distributor" }],
  ]) {
    assert.deepEqual(await definition(match), ["definition"])
    assert.deepEqual(await definition(miss), [])
  }
  const heading = draft.clauses[draft.order.find(id => /acceptance/i.test(draft.clauses[id].attrs?.title ?? ""))]
  assert(heading)
  heading.content = [{ type: "paragraph", content: [{ type: "text", text: "The crimson ledger records acceptance." }] }]
  draft.clauses[source].content[0].content[1].attrs.target = draft.order.find(id => draft.clauses[id] === heading)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 4, draft })).revision, 5)
  assert.deepEqual(kinds(await find("crimson ledger", { definitions: true })), ["definition"])
  assert.deepEqual(kinds(await find("crimson ledger", { definitions: true, purpose: "acceptance" })), ["clause"])
  assert.equal((await changeContractGoverningLaw(pool, scope, { requestId: randomUUID(), base: 5, law: null })).revision, 6)
  assert.deepEqual(kinds(await find("crimson ledger", { law: "unset", definitions: true })), ["definition"])

  // Versions published before dates were recorded stay searchable until a date filter is used.
  await admin.query("UPDATE crossclause.project_template SET published_at = NULL WHERE organisation_id = $1", [scope.organisationId])
  assert(kinds(await find("saffron")).includes("template"))
  assert(!kinds(await find("saffron", { dates: { start: day(-1), end: day(1) } })).includes("template"))

  // Replay the upgrade that introduced the index, then roll the disposable database back.
  const upgrade = await readFile("db/migrations/0040_index_current_clauses.sql", "utf8")
  const connection = await admin.connect()
  const rows = async () => (await connection.query(`
    SELECT revision, clause_id, title, body FROM crossclause.contract_clause_search WHERE contract_id = $1 ORDER BY clause_id`,
  [scope.contractId])).rows
  try {
    const before = await rows()
    assert.equal(before.length, draft.order.length)
    await connection.query("BEGIN")
    await connection.query(`
      DROP TRIGGER revision_index_clauses ON crossclause.contract_revision;
      DROP TRIGGER contract_prune_index ON crossclause.contract;
      DROP FUNCTION crossclause.index_new_revision(), crossclause.prune_old_clause_index();
      DROP FUNCTION crossclause.index_clause_content(uuid, uuid, uuid, integer, jsonb);
      DROP TABLE crossclause.contract_clause_search CASCADE;
      SET LOCAL ROLE crossclause_migrator;
    `)
    await connection.query(upgrade)
    await connection.query("RESET ROLE")
    assert.deepEqual(await rows(), before)
  } finally {
    await connection.query("ROLLBACK")
    connection.release()
  }
} finally {
  await Promise.all([pool.end(), admin.end()])
}
