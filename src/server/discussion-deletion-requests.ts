// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export type DiscussionDeletionSelection = {
  contractId: string
  noteId: string
  revision: number
  policyVersion: number
  holdVersion: number
  activityPosition: number
  reactions: number
}

const matchesReview = `
  (organisation_id, project_id, contract_id, note_id, anchor_revision,
    policy_version, hold_version, activity_position, reaction_count) = ($1, $2, $3, $4, $5, $6, $7, $8, $9)`

const candidateForReview = `
  FROM crossclause.discussion_deletion_candidate
  WHERE (${matchesReview}) AND review_at <= statement_timestamp()`

export function requestDiscussionDeletion(pool: Pool, scope: ProjectScope, selection: DiscussionDeletionSelection, requestId: string) {
  const { contractId, noteId, revision, policyVersion, holdVersion, activityPosition, reactions } = selection
  const isInt = (value: number) => Number.isInteger(value) && value >= 0 && value <= 2_147_483_647
  if (![scope.projectId, contractId, noteId, requestId].every(validUuid) ||
    ![revision, policyVersion, holdVersion, activityPosition].every(isInt) ||
    revision === 0 || policyVersion === 0 || holdVersion % 2 !== 0 ||
    !Number.isSafeInteger(reactions) || reactions < 0) {
    return Promise.resolve("unavailable" as const)
  }

  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, contractId, noteId, revision, policyVersion, holdVersion,
      activityPosition, reactions, requestId, scope.actorId]
    const { rowCount } = await client.query(`
      INSERT INTO crossclause.discussion_deletion_request
        (organisation_id, project_id, contract_id, note_id, anchor_revision, policy_version, hold_version,
         activity_position, reaction_count, request_id, recorded_by, author_name)
      SELECT candidate.*, $10::uuid, actor.account_id, actor.display_name
      FROM (
        SELECT organisation_id, project_id, contract_id, note_id, anchor_revision, policy_version, hold_version,
          activity_position, reaction_count
        ${candidateForReview}
      ) AS candidate
      JOIN crossclause.account AS actor ON actor.account_id = $11 AND actor.auth_user_id = $11
      ON CONFLICT DO NOTHING
    `, keys)
    if (rowCount) return "recorded"

    const { rowCount: existing } = await client.query(`
      SELECT FROM crossclause.discussion_deletion_request
      WHERE (${matchesReview}) AND ((request_id = $10 AND recorded_by = $11) OR EXISTS (SELECT ${candidateForReview}))
    `, keys)
    return existing ? "recorded" : "unavailable"
  })
}
