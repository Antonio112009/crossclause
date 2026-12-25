// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { Pool } from "pg"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const histories = [
  "client_name_copy", "company_bank_view_change", "document_export_event", "organisation_client_name_change",
  "organisation_isolation_event", "organisation_member_restoration", "organisation_member_revocation",
  "organisation_member_role_change", "organisation_ownership_transfer", "organisation_two_factor_event",
  "project_access_event", "project_client_link_event", "project_preservation_hold_event", "project_retention_event",
  "project_template_availability_event", "word_export_event",
]

try {
  const { rows } = await pool.query(`
    SELECT relation.relname AS name,
      has_any_column_privilege(relation.oid, 'UPDATE') AS "canUpdate",
      has_table_privilege(relation.oid, 'DELETE') AS "canDelete",
      has_table_privilege(relation.oid, 'TRUNCATE') AS "canTruncate"
    FROM pg_class AS relation JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
    WHERE schema.nspname = 'crossclause' AND relation.relkind IN ('r', 'p', 'v')
      AND (relation.relname = ANY($1) OR relation.relname LIKE '%\\_event')
    ORDER BY relation.relname
  `, [histories])
  // A new event table must join this list.
  assert.deepEqual(rows.map(row => row.name).sort(), [...histories].sort())
  for (const { name, ...privileges } of rows) {
    assert.deepEqual(privileges, { canUpdate: false, canDelete: false, canTruncate: false }, name)
    await assert.rejects(pool.query(`UPDATE crossclause.${name} SET organisation_id = organisation_id`), { code: "42501" }, name)
    await assert.rejects(pool.query(`DELETE FROM crossclause.${name}`), { code: "42501" }, name)
  }
} finally {
  await pool.end()
}
