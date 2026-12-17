// SPDX-License-Identifier: AGPL-3.0-only
import type { DraftCursor, DraftParticipant } from "../lib/draft-save.ts"
import type { ContractScope } from "./contracts.ts"

type Lease = { participant: DraftParticipant; sequence: number; cursorTime: number; close(): void }

function roomKey(scope: ContractScope) {
  return [scope.organisationId, scope.projectId, scope.contractId].join("/").toLowerCase()
}

function tabKey(scope: ContractScope, tab: string) {
  return scope.actorId + "/" + tab.toLowerCase()
}

export function createDraftPresence(leaseMs = 8000) {
  const rooms = new Map<string, Map<string, Lease>>()

  function join(scope: ContractScope, tab: string, name: string, mode: DraftParticipant["mode"]) {
    const roomId = roomKey(scope)
    const tabId = tabKey(scope, tab)
    rooms.get(roomId)?.get(tabId)?.close()
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    const lease: Lease = { participant: { id: scope.actorId, name, mode }, sequence: 0, cursorTime: 0, close }

    function remove() {
      const room = rooms.get(roomId)
      if (room?.get(tabId) !== lease) return
      room.delete(tabId)
      if (!room.size) rooms.delete(roomId)
    }

    function close() {
      closed = true
      clearTimeout(timer)
      remove()
    }

    function renew(currentMode: DraftParticipant["mode"]) {
      if (closed) return
      const room = rooms.get(roomId) ?? new Map<string, Lease>()
      // A newer connection for this tab owns its presence.
      if (room.has(tabId) && room.get(tabId) !== lease) return
      const { cursor, ...current } = lease.participant
      lease.participant = currentMode === "editing" && cursor
        ? { ...current, mode: currentMode, cursor }
        : { ...current, mode: currentMode }
      room.set(tabId, lease)
      rooms.set(roomId, room)
      clearTimeout(timer)
      timer = setTimeout(remove, leaseMs)
      timer.unref()
    }

    function colleagues() {
      const activeTabs = new Map<string, Lease>()
      for (const active of rooms.get(roomId)?.values() ?? []) {
        const { id, mode, cursor } = active.participant
        if (id === scope.actorId) continue
        const previous = activeTabs.get(id)
        const hasNewerCursor = cursor && (!previous?.participant.cursor || previous.cursorTime < active.cursorTime)
        if (!previous || hasNewerCursor || (!previous.participant.cursor && mode === "editing")) activeTabs.set(id, active)
      }
      return [...activeTabs.values()].map(({ participant }) => participant)
        .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    }

    renew(mode)
    return { renew, close, colleagues }
  }

  function updateCursor(scope: ContractScope, tab: string, sequence: number, cursor: DraftCursor | null) {
    const lease = rooms.get(roomKey(scope))?.get(tabKey(scope, tab))
    if (!lease || lease.participant.mode !== "editing") return false
    if (sequence > lease.sequence) {
      lease.sequence = sequence
      lease.cursorTime = Date.now()
      lease.participant = { ...lease.participant, cursor: cursor ?? undefined }
    }
    return true
  }

  return { join, updateCursor }
}

export const { join: joinDraft, updateCursor: recordDraftCursor } = createDraftPresence()
