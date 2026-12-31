// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import {
  setWorkspaceNotificationRead, unreadAgentAlerts, validWorkspaceNotificationType, workspaceNotificationCursor, workspaceNotificationPriority,
} from "../../../src/server/workspace-notifications.ts"

test("COL-005 agent and schedule notices keep their cursor, distinguish decisions from completion and respect disabled chat", async () => {
  const before = process.env.CROSSCLAUSE_LOCAL_CHAT
  const cursorAt = "2026-12-21T09:36:27.776801Z"
  const keys = ["agent", "schedule"].map(source => ({
    projectId: randomUUID(), contractId: randomUUID(), subjectId: randomUUID(), eventId: randomUUID(), source,
  }))
  const priorities = {
    "agent-decision": "attention", "agent-stopped": "attention", "agent-completed": "routine",
    "schedule-approval": "attention", "schedule-blocked": "attention",
  }
  try {
    process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
    for (const key of keys) {
      const cursor = [cursorAt, key.projectId, key.contractId, key.subjectId, key.eventId, key.source].join(",")
      assert.deepEqual(workspaceNotificationCursor(cursor), { ...key, cursorAt })
      assert.equal(workspaceNotificationCursor(cursor.replace(key.eventId, "")), null)
    }
    for (const [type, priority] of Object.entries(priorities)) {
      assert(validWorkspaceNotificationType(type))
      assert.equal(workspaceNotificationPriority(type), priority)
    }
    assert.equal(validWorkspaceNotificationType("agent-queued"), false)
    assert.equal(validWorkspaceNotificationType("schedule-queued"), false)
    process.env.CROSSCLAUSE_LOCAL_CHAT = "0"
    for (const type of Object.keys(priorities)) assert.equal(validWorkspaceNotificationType(type), false)
    assert(validWorkspaceNotificationType("check-completed"))
    const scope = { actorId: randomUUID(), organisationId: randomUUID() }
    const pool = { connect: () => assert.fail("Disabled tasks cannot be counted or acknowledged") }
    assert.equal(await unreadAgentAlerts(pool, scope), 0)
    for (const key of keys) assert.equal(await setWorkspaceNotificationRead(pool, scope, key, true), false)
  } finally {
    if (before === undefined) delete process.env.CROSSCLAUSE_LOCAL_CHAT
    else process.env.CROSSCLAUSE_LOCAL_CHAT = before
  }
})
