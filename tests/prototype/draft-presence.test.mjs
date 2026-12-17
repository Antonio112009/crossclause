// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { createDraftPresence } from "../../src/server/draft-presence.ts"

const scope = { organisationId: "company", projectId: "project", contractId: "agreement", actorId: "owner" }

test("COL-002 names are scoped to one draft and multiple tabs retain one account and its active mode", () => {
  const { join } = createDraftPresence()
  const owner = join(scope, "owner-tab", "Owner", "editing")
  const readerScope = { ...scope, actorId: "reader" }
  const reading = join(readerScope, "first", "Colleague", "viewing")
  const editing = join(readerScope, "second", "Colleague", "editing")
  const outside = join({ ...scope, contractId: "other", actorId: "outside" }, "first", "Other person", "editing")
  try {
    assert.deepEqual(owner.colleagues(), [{ id: "reader", name: "Colleague", mode: "editing" }])
    assert.deepEqual(outside.colleagues(), [])
    assert.deepEqual(reading.colleagues(), [{ id: "owner", name: "Owner", mode: "editing" }])
    editing.renew("viewing")
    assert.deepEqual(owner.colleagues(), [{ id: "reader", name: "Colleague", mode: "viewing" }])
  } finally {
    for (const connection of [owner, reading, editing, outside]) connection.close()
  }
})

test("COL-002 an old connection cannot remove its replacement and unrenewed presence expires", async () => {
  const { join } = createDraftPresence(30)
  const owner = join(scope, "owner-tab", "Owner", "editing")
  const other = { ...scope, actorId: "reader" }
  const old = join(other, "same-tab", "Colleague", "editing")
  const fresh = join(other, "same-tab", "Colleague", "viewing")
  try {
    old.close()
    assert.deepEqual(owner.colleagues(), [{ id: "reader", name: "Colleague", mode: "viewing" }])
    await delay(50)
    assert.deepEqual(owner.colleagues(), [])
  } finally {
    owner.close()
    fresh.close()
  }
})

test("COL-002 cursor updates require the actor’s own editing tab and cannot replay an older position", () => {
  const { join, updateCursor } = createDraftPresence()
  const owner = join(scope, "owner-tab", "Owner", "editing")
  const readerScope = { ...scope, actorId: "reader" }
  const viewer = join(readerScope, "viewer-tab", "Viewer", "viewing")
  const position = { revision: 3, anchor: 4, head: 12 }
  try {
    assert.equal(updateCursor(readerScope, "owner-tab", 1, position), false)
    assert.equal(updateCursor(readerScope, "viewer-tab", 1, position), false)
    assert.equal(updateCursor(scope, "owner-tab", 2, position), true)
    assert.equal(updateCursor(scope, "owner-tab", 1, { ...position, head: 5 }), true)
    assert.deepEqual(viewer.colleagues()[0].cursor, position)
    owner.renew("viewing")
    assert.equal(viewer.colleagues()[0].cursor, undefined)
  } finally {
    owner.close()
    viewer.close()
  }
})
