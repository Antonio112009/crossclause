// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { Pool } from "pg"
import { createContract, duplicateContractSnapshot, listContractRevisions, listContracts, readContract, saveContract } from "../../src/server/contracts.ts"
import { createClauseNote, listContractNotes, recordClauseActivity } from "../../src/server/contract-notes.ts"
import { listContractSnapshots, nameContractSnapshot, restoreContractSnapshot } from "../../src/server/contract-snapshots.ts"
import { listSigningDeclarations, recordSigningDeclaration } from "../../src/server/snapshot-signing.ts"
import { listDraftingDecisions, recordDraftingDecision } from "../../src/server/drafting-decisions.ts"
import { withOrganisationRead } from "../../src/server/organisations.ts"
import { addClause, clientDraftFromEditor, excerpt, moveClause, readDraft, references, removeClause, targetClause } from "../../src/lib/contract.ts"
import { findStarterTemplate } from "../../src/lib/starter-templates.ts"

test("DOC-001 DOC-003 project drafts open at their saved revision and reject conflicting writes", async t => {
  const pool = new Pool({ max: 2 })
  t.after(() => pool.end())
  const owner = {
    actorId: "10000000-0000-4000-8000-000000000001",
    organisationId: "20000000-0000-4000-8000-000000000001",
    projectId: "30000000-0000-4000-8000-000000000001",
    contractId: randomUUID(),
  }
  const reader = { ...owner, actorId: "10000000-0000-4000-8000-000000000012" }
  const otherOrganisation = { ...owner, organisationId: "20000000-0000-4000-8000-000000000002" }
  const summary = { id: owner.contractId, title: "Test services agreement" }
  assert.equal(await createContract(pool, reader, summary.title), null)
  assert.equal(await createContract(pool, otherOrganisation, summary.title), null)
  const created = await Promise.all([createContract(pool, owner, summary.title), createContract(pool, owner, summary.title)])
  assert.deepEqual(created, [summary, summary])
  assert.deepEqual(await listContracts(pool, owner), [summary])
  assert.deepEqual(await listContracts(pool, otherOrganisation), [])
  assert.equal(await readContract(pool, otherOrganisation), null)
  assert.equal((await readContract(pool, reader)).canEdit, false)

  const initial = await readContract(pool, owner)
  assert.equal(initial.revision, 1)
  assert.equal(initial.canEdit, true)
  const edit = text => {
    const draft = structuredClone(initial.draft)
    draft.clauses[draft.order[0]].content[0].content = [{ type: "text", text }]
    return { requestId: randomUUID(), base: 1, draft }
  }
  const first = edit("Fourteen days")
  const second = edit("Thirty days")
  assert.deepEqual(await saveContract(pool, reader, first), { status: "unavailable" })
  const results = await Promise.all([saveContract(pool, owner, first), saveContract(pool, owner, second)])
  assert.deepEqual(results.map(result => result.status).sort(), ["conflict", "saved"])
  const winnerIndex = results.findIndex(result => result.status === "saved")
  const winner = [first, second][winnerIndex]
  const conflict = results.find(result => result.status === "conflict")
  assert.equal(conflict.current.revision, 2)
  assert.equal(conflict.current.savedAt.toISOString(), results[winnerIndex].savedAt.toISOString())
  assert.deepEqual(conflict.current.draft, winner.draft)
  assert.deepEqual(await saveContract(pool, owner, winner), results[winnerIndex])
  const saved = await readContract(pool, reader)
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.draft, winner.draft)
  assert.deepEqual((await listContractRevisions(pool, reader)).revisions.map(entry => entry.revision), [2, 1])
  assert.deepEqual((await listContractRevisions(pool, reader, 2)).revisions.map(entry => entry.revision), [1])
  assert.deepEqual((await listContractRevisions(pool, otherOrganisation)).revisions, [])
  assert.equal(await readContract(pool, otherOrganisation, 1), null)
  assert.deepEqual((await readContract(pool, reader, 1)).draft, initial.draft)

  for (let base = 2; base < 32; base++) {
    const result = await saveContract(pool, owner, { requestId: randomUUID(), base, draft: winner.draft })
    assert.equal(result.status, "saved")
  }
  const firstPage = await listContractRevisions(pool, reader)
  assert.equal(firstPage.revisions.length, 30)
  assert.equal(firstPage.revisions[0].revision, 32)
  assert.equal(firstPage.olderThan, 3)
  const olderPage = await listContractRevisions(pool, reader, firstPage.olderThan)
  assert.deepEqual(olderPage.revisions.map(entry => entry.revision), [2, 1])
  assert.equal(olderPage.olderThan, undefined)

  await t.test("DOC-004 named snapshots stay fixed and restoring the first creates another attributed revision", async () => {
    const first = { id: randomUUID(), revision: 1, name: "Original terms" }
    const later = { id: randomUUID(), revision: 32, name: "Reviewed terms" }
    assert.equal(await nameContractSnapshot(pool, reader, first), null)
    assert.equal(await nameContractSnapshot(pool, otherOrganisation, first), null)
    assert.equal(await nameContractSnapshot(pool, owner, { ...first, revision: 33 }), null)
    const original = await nameContractSnapshot(pool, owner, first)
    assert(original)
    assert.deepEqual(await nameContractSnapshot(pool, owner, first), original)
    const reviewed = await nameContractSnapshot(pool, owner, later)
    assert(reviewed)
    assert.deepEqual((await listContractSnapshots(pool, reader)).map(snapshot => snapshot.revision), [32, 1])
    assert.deepEqual(await listContractSnapshots(pool, otherOrganisation), [])

    const input = { requestId: randomUUID(), base: 32 }
    assert.deepEqual(await restoreContractSnapshot(pool, reader, first.id, input), { status: "unavailable" })
    assert.deepEqual(await restoreContractSnapshot(pool, owner, first.id, { ...input, base: 1 }), { status: "conflict", revision: 32 })
    const restored = await restoreContractSnapshot(pool, owner, first.id, input)
    assert.equal(restored.status, "saved")
    assert.equal(restored.revision, 33)
    assert.deepEqual(await restoreContractSnapshot(pool, owner, first.id, input), restored)
    assert.deepEqual((await readContract(pool, reader)).draft, initial.draft)
    assert.deepEqual((await readContract(pool, reader, 32)).draft, winner.draft)
    assert.deepEqual(await listContractSnapshots(pool, reader), [reviewed, original])
    const history = (await listContractRevisions(pool, reader)).revisions
    assert.equal(history[0].restoredFrom, 1)
    assert.equal(history[0].authorId, owner.actorId)
    assert.equal(history[1].revision, 32)
    assert.equal(history[1].authorId, owner.actorId)
  })

  await t.test("DOC-015 external signing stays on the named snapshot and stale corrections cannot overwrite it", async () => {
    const [reviewed, original] = await listContractSnapshots(pool, owner)
    const head = await readContract(pool, owner)
    assert(head.revision > reviewed.revision)
    const input = {
      snapshot: original.id, id: randomUUID(), corrects: null, signedOn: "2026-03-16",
      explanation: "The parties signed this version outside the workspace.",
    }
    assert.equal(await recordSigningDeclaration(pool, reader, input), "unavailable")
    assert.equal(await recordSigningDeclaration(pool, otherOrganisation, input), "unavailable")
    assert.equal(await recordSigningDeclaration(pool, owner, { ...input, snapshot: randomUUID() }), "unavailable")
    assert.equal(await recordSigningDeclaration(pool, owner, { ...input, signedOn: "2026-02-29" }), "unavailable")
    assert.deepEqual(await Promise.all([
      recordSigningDeclaration(pool, owner, input),
      recordSigningDeclaration(pool, owner, input),
    ]), ["saved", "saved"])

    const first = { ...input, id: randomUUID(), corrects: input.id, signedOn: "2026-03-17", explanation: "Corrected signing date." }
    const second = { ...first, id: randomUUID(), signedOn: "2026-03-18" }
    const results = await Promise.all([recordSigningDeclaration(pool, owner, first), recordSigningDeclaration(pool, owner, second)])
    assert.deepEqual(results.toSorted(), ["conflict", "saved"])
    const correction = [first, second][results.indexOf("saved")]
    assert.equal(await recordSigningDeclaration(pool, owner, correction), "saved")
    assert.equal(await recordSigningDeclaration(pool, owner, { ...input, explanation: "A stale replacement." }), "conflict")

    const recorded = await listSigningDeclarations(pool, reader)
    const [latest, previous] = recorded.get(original.id)
    assert.deepEqual([latest.signedOn, previous.signedOn], [correction.signedOn, input.signedOn])
    assert.deepEqual([latest.explanation, previous.explanation], [correction.explanation, input.explanation])
    assert(latest.author && previous.author && latest.declaredAt instanceof Date && previous.declaredAt instanceof Date)
    assert.equal(recorded.has(reviewed.id), false)
    assert.equal((await listSigningDeclarations(pool, otherOrganisation)).size, 0)
    assert.deepEqual(await readContract(pool, owner), head)
  })

  await t.test("DOC-013 internal notes retain the author and original clause after moves and deletion", async () => {
    const saved = await readContract(pool, owner)
    const first = saved.draft.order[0]
    const second = `clause-${randomUUID()}`
    const draft = addClause(saved.draft, first, second, "Notices")
    const extended = await saveContract(pool, owner, { requestId: randomUUID(), base: saved.revision, draft })
    assert.equal(extended.status, "saved")
    const input = {
      id: randomUUID(), revision: extended.revision, clause: first, reason: "client", body: " Check this term with the client. ",
    }

    assert.equal(await createClauseNote(pool, reader, input), null)
    assert.equal(await createClauseNote(pool, otherOrganisation, input), null)
    assert.equal(await createClauseNote(pool, owner, { ...input, clause: second, revision: 1 }), null)
    const created = await Promise.all([createClauseNote(pool, owner, input), createClauseNote(pool, owner, input)])
    const note = created[0]
    assert(note)
    assert.deepEqual(created, [note, note])
    assert.equal(note.body, "Check this term with the client.")
    assert.equal(note.reason, "client")
    assert.equal(note.clause, first)
    assert(note.author)
    assert.equal(await createClauseNote(pool, owner, { ...input, body: "Do not replace an existing note." }), null)
    assert.deepEqual(await listContractNotes(pool, reader), [])
    assert.deepEqual(await listContractNotes(pool, otherOrganisation), [])

    const moved = moveClause(draft, first, 1)
    const later = await saveContract(pool, owner, { requestId: randomUUID(), base: extended.revision, draft: moved })
    assert.equal(later.status, "saved")
    assert.equal((await readContract(pool, owner)).draft.order[1], first)
    assert.deepEqual(await listContractNotes(pool, owner), [{ ...note, activity: [] }])
    const next = await saveContract(pool, owner, { requestId: randomUUID(), base: later.revision, draft: removeClause(moved, first) })
    assert.equal(next.status, "saved")
    assert(!(await readContract(pool, owner)).draft.order.includes(first))
    assert.deepEqual(await listContractNotes(pool, owner), [{ ...note, activity: [] }])
    assert((await readContract(pool, owner, note.revision)).draft.order.includes(first))
  })

  await t.test("COL-004 clause discussions keep ordered, attributable actions with safe retries", async () => {
    const [note] = await listContractNotes(pool, owner)
    const reply = { id: randomUUID(), noteId: note.id, kind: "reply", body: "Please confirm the payment term." }
    assert.equal(await recordClauseActivity(pool, reader, reply), null)
    assert.equal(await recordClauseActivity(pool, otherOrganisation, reply), null)
    assert.equal(await recordClauseActivity(pool, owner, { ...reply, noteId: randomUUID() }), null)
    assert.equal(await recordClauseActivity(pool, owner, { ...reply, body: "  " }), null)
    assert.deepEqual(await Promise.all([
      recordClauseActivity(pool, owner, reply),
      recordClauseActivity(pool, owner, reply),
    ]), ["recorded", "recorded"])
    assert.equal(await recordClauseActivity(pool, owner, { ...reply, body: "A different reply." }), null)

    const first = { id: randomUUID(), noteId: note.id, kind: "resolve" }
    const second = { ...first, id: randomUUID() }
    const outcomes = await Promise.all([recordClauseActivity(pool, owner, first), recordClauseActivity(pool, owner, second)])
    assert.deepEqual(outcomes.toSorted(), ["recorded", "unchanged"])
    const unchanged = [first, second][outcomes.indexOf("unchanged")]
    const reopened = { id: randomUUID(), noteId: note.id, kind: "reopen" }
    assert.equal(await recordClauseActivity(pool, owner, reopened), "recorded")
    assert.equal(await recordClauseActivity(pool, owner, unchanged), "unchanged")

    const [later] = await listContractNotes(pool, owner)
    assert.equal(later.revision, note.revision)
    assert.equal(later.clause, note.clause)
    assert.deepEqual(later.activity.map(event => event.kind), ["reply", "resolve", "reopen"])
    assert.equal(later.activity[0].body, reply.body)
    assert(later.activity.every(event => event.author === note.author && Number.isFinite(Date.parse(event.createdAt))))
    assert.deepEqual(await listContractNotes(pool, reader), [])
  })

  await t.test("TPL-007 a starter creates independent clause identities and records its version", async () => {
    const starter = findStarterTemplate("sow")
    const reference = { id: starter.id, version: starter.version }
    const firstScope = { ...owner, contractId: randomUUID() }
    const secondScope = { ...owner, contractId: randomUUID() }
    const title = "Synthetic starter draft"
    assert.equal(await createContract(pool, { ...reader, contractId: firstScope.contractId }, title, reference), null)
    assert.equal(await createContract(pool, firstScope, title, { ...reference, version: starter.version + 1 }), null)

    const [first, retried] = await Promise.all([
      createContract(pool, firstScope, title, reference),
      createContract(pool, firstScope, title, reference),
    ])
    assert(first)
    assert.deepEqual(first, retried)
    assert.equal(await createContract(pool, firstScope, title), null)
    assert(await createContract(pool, secondScope, title, reference))

    const stored = await readContract(pool, firstScope)
    const copy = await readContract(pool, secondScope)
    assert.equal(stored.revision, 1)
    assert.equal(stored.starterId, reference.id)
    assert.equal(stored.starterVersion, reference.version)
    assert.deepEqual(stored.draft.order.map(id => stored.draft.clauses[id].attrs.title), starter.clauses)
    assert(stored.draft.order.every(id => stored.draft.clauses[id].content.length === 1 &&
      stored.draft.clauses[id].content[0].type === "paragraph" && !stored.draft.clauses[id].content[0].content?.length))
    assert(stored.draft.order.every(id => !copy.draft.order.includes(id)))

    stored.draft.clauses[stored.draft.order[0]].content[0].content = [{ type: "text", text: "Independent draft text." }]
    assert.equal((await saveContract(pool, firstScope, { requestId: randomUUID(), base: 1, draft: stored.draft })).status, "saved")
    assert.deepEqual(await readContract(pool, secondScope), copy)
  })

  await t.test("LAW-001 an explicit governing law survives draft saves, fixed views and restoration", async () => {
    const starter = findStarterTemplate("sow")
    const reference = { id: starter.id, version: starter.version }
    const scoped = { ...owner, contractId: randomUUID() }
    const law = { code: "SC", customName: null }
    const title = "Synthetic selection of governing law"
    const created = await createContract(pool, scoped, title, reference, law)
    assert(created)
    assert.deepEqual(await createContract(pool, scoped, title, reference, law), created)
    assert.equal(await createContract(pool, scoped, title, reference, { code: "EW", customName: null }), null)
    assert.equal(await createContract(pool, scoped, title, reference), null)

    const first = await readContract(pool, scoped, 1)
    assert.deepEqual(first.governingLaw, law)
    assert.equal(first.starterId, reference.id)
    const snapshot = await nameContractSnapshot(pool, scoped, { id: randomUUID(), revision: 1, name: "Original selection" })
    const clause = first.draft.order[0]
    first.draft.clauses[clause].content[0].content = [{ type: "text", text: "Updated draft text." }]
    assert.equal((await saveContract(pool, scoped, { requestId: randomUUID(), base: 1, draft: first.draft })).status, "saved")
    assert.deepEqual((await readContract(pool, scoped)).governingLaw, law)
    assert.deepEqual((await readContract(pool, scoped, 1)).governingLaw, law)
    assert.equal((await restoreContractSnapshot(pool, scoped, snapshot.id, { requestId: randomUUID(), base: 2 })).status, "saved")
    assert.deepEqual((await readContract(pool, scoped)).governingLaw, law)
    assert.equal((await readContract(pool, owner, 1)).governingLaw, null)
  })
})

test("DOC-011 DOC-015 a same-project snapshot copy keeps its text and links without private history", async t => {
  const pool = new Pool({ max: 2 })
  t.after(() => pool.end())
  const source = {
    actorId: "10000000-0000-4000-8000-000000000001",
    organisationId: "20000000-0000-4000-8000-000000000001",
    projectId: "30000000-0000-4000-8000-000000000001",
    contractId: randomUUID(),
  }
  const law = { code: "SC", customName: null }
  assert(await createContract(pool, source, "Original services agreement", undefined, law))
  const snapshotDraft = structuredClone(readDraft(null))
  const missing = `clause-${randomUUID()}`
  snapshotDraft.clauses.services.content[0].content.push({ type: "reference", attrs: { target: missing } })
  snapshotDraft.clauses.definitions.content[0].content[0].marks = [{ type: "bold" }]
  const save = (scope, base, draft) => saveContract(pool, scope, { requestId: randomUUID(), base, draft })
  assert.equal((await save(source, 1, snapshotDraft)).status, "saved")
  const snapshot = await nameContractSnapshot(pool, source, { id: randomUUID(), revision: 2, name: "Agreed version" })
  assert(snapshot)
  assert.equal(await recordSigningDeclaration(pool, source, {
    snapshot: snapshot.id, id: randomUUID(), corrects: null, signedOn: "2026-03-16", explanation: "Signed outside Crossclause.",
  }), "saved")
  assert(await createClauseNote(pool, source, {
    id: randomUUID(), revision: 2, clause: "definitions", reason: "client", body: "Private context for the original.",
  }))
  const newer = structuredClone(snapshotDraft)
  newer.clauses.definitions.content[0].content[0].text = "Working revision only."
  assert.equal((await save(source, 2, newer)).status, "saved")
  const laterSnapshot = await nameContractSnapshot(pool, source, { id: randomUUID(), revision: 3, name: "Working revision" })

  const input = { snapshotId: snapshot.id, copyId: randomUUID(), title: "Independent services draft" }
  const copy = { ...source, contractId: input.copyId }
  const reader = { ...source, actorId: "10000000-0000-4000-8000-000000000012" }
  const otherOrganisation = { ...source, organisationId: "20000000-0000-4000-8000-000000000002" }
  assert.equal(await duplicateContractSnapshot(pool, reader, input), null)
  assert.equal(await duplicateContractSnapshot(pool, otherOrganisation, input), null)
  assert.equal(await duplicateContractSnapshot(pool, source, { ...input, snapshotId: randomUUID() }), null)
  assert.equal(await duplicateContractSnapshot(pool, source, { ...input, copyId: source.contractId }), null)
  const summary = { id: input.copyId, title: input.title }
  assert.deepEqual(await Promise.all([
    duplicateContractSnapshot(pool, source, input), duplicateContractSnapshot(pool, source, input),
  ]), [summary, summary])
  assert.equal(await createContract(pool, copy, input.title, undefined, law), null)
  assert.equal(await duplicateContractSnapshot(pool, source, { ...input, snapshotId: laterSnapshot.id }), null)

  const current = await readContract(pool, copy)
  const { draft } = current
  assert.equal(current.revision, 1)
  assert.deepEqual(current.governingLaw, law)
  assert.equal(draft.order.length, snapshotDraft.order.length)
  assert(draft.order.every(id => id.startsWith("clause-") && !snapshotDraft.order.includes(id)))
  const [definitions, services, acceptance, payment] = draft.order
  assert.equal(targetClause(references(draft.clauses[acceptance])[0]), definitions)
  assert.equal(targetClause(references(draft.clauses[payment])[0]), acceptance)
  assert(!draft.order.includes(targetClause(references(draft.clauses[services])[0])))
  assert(!references(draft.clauses[services]).includes(missing))
  assert.match(excerpt(draft.clauses[acceptance], draft.order), /five Business Days/)
  assert.match(excerpt(draft.clauses[services], draft.order), /Unresolved reference/)
  assert.deepEqual(draft.clauses[definitions].content, snapshotDraft.clauses.definitions.content)
  const client = clientDraftFromEditor(draft, { title: input.title, supplier: "", client: "" })
  assert.deepEqual(client.clauses[2].blocks[0].content.find(run => run.kind === "reference"), {
    kind: "reference", label: "Business Day", target: definitions,
  })
  assert.deepEqual(await listContractSnapshots(pool, copy), [])
  assert.equal((await listSigningDeclarations(pool, copy)).size, 0)
  assert.deepEqual(await listContractNotes(pool, copy), [])
  assert.equal((await listSigningDeclarations(pool, source)).size, 1)

  const edited = structuredClone(draft)
  edited.clauses[definitions].content[0].content[0].text = "Copy only."
  assert.equal((await save(copy, 1, edited)).status, "saved")
  assert.deepEqual((await readContract(pool, source, 2)).draft, snapshotDraft)
  assert.deepEqual((await readContract(pool, source)).draft, newer)
  assert.deepEqual(await duplicateContractSnapshot(pool, source, input), summary)
  assert.deepEqual((await readContract(pool, copy)).draft, edited)
})

test("REV-011 saved and deferred drafting decisions retain their actor, revision and retry history", async t => {
  const pool = new Pool({ max: 2 })
  t.after(() => pool.end())
  const owner = {
    actorId: "10000000-0000-4000-8000-000000000001",
    organisationId: "20000000-0000-4000-8000-000000000001",
    projectId: "30000000-0000-4000-8000-000000000001",
    contractId: randomUUID(),
  }
  const reader = { ...owner, actorId: "10000000-0000-4000-8000-000000000012" }
  const otherOrganisation = { ...owner, organisationId: "20000000-0000-4000-8000-000000000002" }
  assert(await createContract(pool, owner, "Decision fixture", { id: "sow", version: 1 }))
  const original = await readContract(pool, owner)
  const scopeClause = original.draft.order.find(id => original.draft.clauses[id].attrs.title === "Scope and deliverables")
  const defer = { id: randomUUID(), replaces: null, revision: 1, question: "scope-exclusions", state: "deferred", body: null }
  assert.equal(await recordDraftingDecision(pool, reader, defer), "unavailable")
  assert.equal(await recordDraftingDecision(pool, otherOrganisation, defer), "unavailable")
  assert.equal(await recordDraftingDecision(pool, owner, { ...defer, question: "unknown" }), "unavailable")
  assert.equal(await recordDraftingDecision(pool, owner, { ...defer, revision: 99 }), "unavailable")
  assert.equal(await recordDraftingDecision(pool, owner, { ...defer, state: "answered" }), "invalid")
  assert.deepEqual(await Promise.all([
    recordDraftingDecision(pool, owner, defer), recordDraftingDecision(pool, owner, defer),
  ]), ["saved", "saved"])

  const update = { ...defer, id: randomUUID(), replaces: defer.id, state: "answered", body: "Training is out of scope." }
  const second = { ...update, id: randomUUID(), body: "Client testing is out of scope." }
  const competing = await Promise.all([recordDraftingDecision(pool, owner, update), recordDraftingDecision(pool, owner, second)])
  assert.deepEqual(competing.toSorted(), ["conflict", "saved"])
  const chosen = [update, second][competing.indexOf("saved")]
  assert.equal(await recordDraftingDecision(pool, owner, { ...chosen, body: "Changed request retry." }), "conflict")
  assert.equal(await recordDraftingDecision(pool, owner, defer), "saved")
  const decisions = await listDraftingDecisions(pool, owner)
  assert.equal(decisions.length, 1)
  assert.deepEqual([decisions[0].id, decisions[0].revision, decisions[0].clause, decisions[0].body],
    [chosen.id, 1, scopeClause, chosen.body])
  assert(decisions[0].author && Number.isFinite(Date.parse(decisions[0].recordedAt)))
  assert.deepEqual(await listDraftingDecisions(pool, reader), [])
  assert.deepEqual(await listDraftingDecisions(pool, otherOrganisation), [])

  const reopen = { ...defer, id: randomUUID(), replaces: chosen.id, state: "reopened" }
  assert.equal(await recordDraftingDecision(pool, owner, reopen), "saved")
  assert.equal((await listDraftingDecisions(pool, owner))[0].id, reopen.id)
  const history = await withOrganisationRead(pool, owner, async client => {
    const { rows } = await client.query(`
      SELECT decision_id AS id FROM crossclause.drafting_question_decision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 ORDER BY position
    `, [owner.organisationId, owner.projectId, owner.contractId])
    return rows.map(({ id }) => id)
  })
  assert.deepEqual(history, [defer.id, chosen.id, reopen.id])
  assert.deepEqual(await readContract(pool, owner), original)
})
