// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const manage = (scope, command) => manageCompanyExperience(pool, scope, command)
const read = (scope, revision) => manage(scope, { action: "read", revision })
const id = randomUUID()
const custom = {
  title: "Return of data",
  event: "The supplier returns the data at exit.",
  risk: "The parties may disagree about whether the return was complete.",
  wording: "Data handback requires a signed receipt and a transfer log.",
  triggers: ["data handback", "return of data"],
  criteria: [
    { question: "How is return evidenced?", phrases: ["signed receipt", "written acknowledgement"] },
    { question: "How are transferred records listed?", phrases: ["transfer log"] },
  ],
}
const spec = { topic: "custom", scope: "relevant", safeguards: ["first", "second"], custom }
const proposal = { action: "propose", id, version: 0, spec }
const activation = { action: "activate", id, version: 1, spec, reviewed: true }
const catalogue = { action: "activate", id: randomUUID(), version: 0,
  spec: { topic: "payment", scope: "all", safeguards: ["deadline"] } }
const invalid = { status: "invalid" }, denied = { status: "denied" }, conflict = { status: "conflict" }
const find = report => report.findings.find(finding => finding.rule.id === id)
const rule = report => report.rules.find(item => item.id === id)

async function save(scope, base, text) {
  const services = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  const update = { requestId: randomUUID(), base, draft: { order: ["services"], clauses: { services } } }
  for (let i = 0; i < 2; i++) assert.equal((await saveContract(pool, scope, update)).revision, base + 1)
  const report = await read(scope, base + 1)
  const classic = report.findings.filter(item => item.rule.id === catalogue.id)
  assert.equal(classic.length, 1)
  assert.deepEqual(classic[0].rule, { id: catalogue.id, state: "active", version: 1, ...catalogue.spec })
  assert.equal(report.findings.length, find(report) ? 2 : 1)
  return find(report)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Separate company"))
  for (const scope of [owner, other]) {
    assert(await createProject(pool, scope, scope.projectId, "Data migration"))
    assert(await createContract(pool, scope, "Data services"))
  }
  const email = "scenario-editor@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), role: "editor", email })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Scenario editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const editor = { ...owner, actorId: (await listProjectAccess(pool, owner)).find(person => person.email === email).id }

  assert.deepEqual(await manage(editor, proposal), invalid)
  assert.deepEqual(await manage(owner, { ...activation, version: 0, reviewed: false }), invalid)
  for (const malformed of [
    { ...spec, safeguards: ["second", "first"] },
    { ...spec, custom: { ...custom, description: "Unapproved details" } },
    { ...spec, custom: { ...custom, triggers: ["data.*"] } },
    { ...spec, custom: { ...custom, wording: email } },
  ]) assert.deepEqual(await manage(editor, { ...proposal, reviewed: true, spec: malformed }), invalid)
  assert.deepEqual((await read(owner, 1)).rules, [])

  // Verify the database boundary independently of the action parser.
  const direct = (scope, reviewed, data) => withOrganisationWrite(pool, scope, client => client.query(`
    INSERT INTO crossclause.company_experience_rule
      (organisation_id, rule_id, version, state, topic, scope, safeguards, custom, reviewed)
    VALUES ($1, $2, 1, 'active', 'custom', 'all', ARRAY['first', 'second'], $3, $4)
  `, [organisationId, randomUUID(), data, reviewed]))
  await assert.rejects(direct(owner, false, custom), { code: "23514" })
  await assert.rejects(direct(owner, true, { ...custom, description: "Private" }), { code: "23514" })
  await assert.rejects(direct(editor, true, custom), { code: "42501" })

  const proposed = await manage(editor, { ...proposal, reviewed: true })
  assert.deepEqual(rule(proposed), { id, version: 1, state: "proposed", ...spec })
  assert.deepEqual(await manage(editor, activation), denied)
  assert.deepEqual(await manage(owner, { action: "activate", id, version: 1, spec }), invalid)
  assert.deepEqual(await manage(owner, { ...catalogue, id, version: 1 }), conflict)
  assert.equal((await manage(owner, catalogue)).status, "ready")
  assert.deepEqual(await manage(owner, { ...activation, id: catalogue.id }), conflict)
  assert.equal((await manage(owner, activation)).status, "ready")
  assert.deepEqual(await manage(owner, activation), conflict)
  assert.deepEqual((await read(owner, 1)).findings, [])
  assert.deepEqual((await read(other, 1)).rules, [])
  assert.deepEqual(await read({ ...other, actorId: editor.actorId }, 1), denied)

  // The installation has no model enabled. Another project receives the
  // approved checks on creation, while earlier revisions stay untouched.
  const separate = { ...owner, projectId: randomUUID() }
  assert(await createProject(pool, separate, separate.projectId, "Second project"))
  assert(await createContract(pool, separate, "Another agreement"))
  assert.equal(find(await read(separate, 1)).status, "outside")
  assert.deepEqual(await read({ ...separate, actorId: editor.actorId }, 1), denied)
  const partial = await save(editor, 1, "Data handback requires a signed receipt.")
  assert.equal(partial.status, "missing")
  assert.deepEqual(partial.missing, ["second"])
  assert.deepEqual(partial.rule, { ...spec, id, state: "active", version: 2 })
  assert.deepEqual(partial.clauses.map(clause => clause.id), ["services"])
  const complete = await save(editor, 2, "Data handback requires written acknowledgement. Return of data requires a transfer log.")
  assert.equal(complete.status, "matched")
  assert.deepEqual(complete.missing, [])

  const revised = { ...spec, scope: "all", safeguards: ["first", "second", "third"], custom: {
    ...custom, wording: "Data handback requires a signed receipt, a transfer log and a deletion record.",
    criteria: [...custom.criteria, { question: "How is deletion confirmed?", phrases: ["deletion record"] }],
  } }
  const amendment = { ...activation, version: 2, spec: revised }
  assert.deepEqual(rule(await manage(owner, amendment)), { ...revised, id, version: 3, state: "active" })
  const absent = await save(owner, 3, "Delivery is in May.")
  assert.equal(absent.status, "missing")
  assert.deepEqual(absent.missing, revised.safeguards)
  // Pausing and withdrawing cannot be used to replace the reviewed text.
  for (const state of ["paused", "withdrawn"]) {
    const changed = await withOrganisationWrite(pool, owner, client => client.query(`
      INSERT INTO crossclause.company_experience_rule
        (organisation_id, rule_id, version, state, topic, scope, safeguards, custom)
      VALUES ($1, $2, 4, $3, 'custom', 'all', $4, $5)
    `, [organisationId, id, state, revised.safeguards, { ...revised.custom, risk: "Altered risk." }]))
    assert.equal(changed.rowCount, 0)
  }
  const paused = await manage(owner, { action: "pause", id, version: 3 })
  assert.deepEqual(rule(paused), { ...revised, id, version: 4, state: "paused" })
  assert.equal(await save(editor, 4, custom.wording), undefined)
  assert.equal((await manage(owner, { ...amendment, version: 4 })).status, "ready")
  assert.equal((await save(editor, 5, revised.custom.wording)).status, "matched")
  const withdrawn = await manage(owner, { action: "withdraw", id, version: 5 })
  assert.deepEqual(rule(withdrawn), { ...revised, id, version: 6, state: "withdrawn" })
  assert.deepEqual(await manage(owner, { ...amendment, version: 6 }), conflict)
  assert.equal(await save(editor, 6, "Return of data is agreed."), undefined)
  assert.deepEqual(find(await read(owner, 2)), partial)
  assert.deepEqual(find(await read(editor, 3)), complete)
  assert.deepEqual(find(await read(editor, 4)), absent)
  const audit = await withOrganisationRead(pool, owner, async client => (await client.query(`
    SELECT actor_id, reviewed FROM crossclause.company_experience_rule WHERE rule_id = $1 ORDER BY version
  `, [id])).rows)
  assert.deepEqual(audit.map(row => row.actor_id), [editor.actorId, actorId, actorId, actorId, actorId, actorId])
  assert.deepEqual(audit.map(row => row.reviewed), [true, true, true, false, true, false])
} finally {
  await pool.end()
}
