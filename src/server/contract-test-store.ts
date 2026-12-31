// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type { ChainPin, SavedTest, TestDefinition, TestRef, TestResponse } from "../lib/contract-tests.ts"
import type { ContractScope } from "./contracts.ts"

const keys = ({ organisationId, projectId, contractId, actorId }: ContractScope) =>
  [organisationId, projectId, contractId, actorId]
const owner = "(organisation_id, project_id, contract_id, actor_id) = ($1, $2, $3, $4)"
const fields = "test_id AS id, version, definition, updated_at AS updated"
type Row = Omit<SavedTest, "updated"> & { updated: Date }

function saved(row: Row): SavedTest {
  return { id: row.id, version: row.version, definition: row.definition, updated: row.updated.toISOString() }
}

export async function listContractTests(client: PoolClient, scope: ContractScope): Promise<SavedTest[]> {
  const { rows } = await client.query<Row>(`
    SELECT ${fields} FROM crossclause.contract_test WHERE ${owner} ORDER BY updated_at DESC, test_id
  `, keys(scope))
  return rows.map(saved)
}

// Only the server resolving a chain sees pins. Linked projects may have become inaccessible.
export async function readContractTest(client: PoolClient, scope: ContractScope, test: TestRef, lock = false) {
  const { rows: [row] } = await client.query<Row & { pins: ChainPin[] }>(`
    SELECT ${fields}, pins FROM crossclause.contract_test
    WHERE ${owner} AND test_id = $5 AND version = $6 ${lock ? "FOR SHARE" : ""}
  `, [...keys(scope), test.id, test.version])
  return row ? { ...saved(row), pins: row.pins } : null
}

// Serialise slot allocation for this editor alone. A freed slot never reuses its test ID.
async function lockTests(client: PoolClient, scope: ContractScope) {
  const { rowCount } = await client.query(`
    SELECT pg_advisory_xact_lock(hashtextextended('contract-tests:' || $5::text, 0))
    FROM crossclause.contract WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      AND $4::uuid = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND crossclause.can_edit_project($1, $2)
  `, [...keys(scope), keys(scope).join(":").toLowerCase()])
  return rowCount === 1
}

export { lockTests as lockContractTests }

export async function saveContractTest(client: PoolClient, scope: ContractScope, definition: TestDefinition,
  pins: ChainPin[], test?: TestRef): Promise<TestResponse> {
  if (!await lockTests(client, scope)) return { status: "denied" }
  const values = [...keys(scope), JSON.stringify(definition), JSON.stringify(pins)]
  if (test) {
    const { rows: [row] } = await client.query<Row>(`
      UPDATE crossclause.contract_test SET definition = $5, pins = $6
      WHERE ${owner} AND test_id = $7 AND version = $8 RETURNING ${fields}
    `, [...values, test.id, test.version])
    return row ? { status: "saved", test: saved(row) } : { status: "stale" }
  }
  const { rows: [row] } = await client.query<Row>(`
    INSERT INTO crossclause.contract_test (organisation_id, project_id, contract_id, slot, definition, pins)
    SELECT $1::uuid, $2::uuid, $3::uuid, available.slot, $5::jsonb, $6::jsonb
    FROM generate_series(1, 20) AS available(slot)
    WHERE NOT EXISTS (SELECT FROM crossclause.contract_test t WHERE ${owner} AND t.slot = available.slot)
    ORDER BY available.slot LIMIT 1 RETURNING ${fields}
  `, values)
  return row ? { status: "saved", test: saved(row) } : { status: "limit" }
}

export async function deleteContractTest(client: PoolClient, scope: ContractScope, test: TestRef): Promise<TestResponse> {
  if (!await lockTests(client, scope)) return { status: "denied" }
  const { rowCount } = await client.query(`
    DELETE FROM crossclause.contract_test WHERE ${owner} AND test_id = $5 AND version = $6
  `, [...keys(scope), test.id, test.version])
  return rowCount ? { status: "deleted" } : { status: "stale" }
}
