// SPDX-License-Identifier: AGPL-3.0-only
import type { DraftParticipant } from "../lib/draft-save.ts"
import type { ContractScope } from "./contracts.ts"

type Lease = { participant: DraftParticipant; close(): void }

export function createDraftPresence(leaseMs = 8000) {
  const rooms = new Map<string, Map<string, Lease>>()

  return function join(scope: ContractScope, tab: string, name: string, mode: DraftParticipant["mode"]) {
    const roomId = [scope.organisationId, scope.projectId, scope.contractId].join("/").toLowerCase()
    const tabId = scope.actorId + "/" + tab.toLowerCase()
    rooms.get(roomId)?.get(tabId)?.close()
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    const lease = { participant: { id: scope.actorId, name, mode }, close }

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
      lease.participant = { ...lease.participant, mode: currentMode }
      room.set(tabId, lease)
      rooms.set(roomId, room)
      clearTimeout(timer)
      timer = setTimeout(remove, leaseMs)
      timer.unref()
    }

    function colleagues() {
      const people = new Map<string, DraftParticipant>()
      for (const { participant } of rooms.get(roomId)?.values() ?? []) {
        if (participant.id !== scope.actorId && (!people.has(participant.id) || participant.mode === "editing")) {
          people.set(participant.id, participant)
        }
      }
      return [...people.values()].sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
    }

    renew(mode)
    return { renew, close, colleagues }
  }
}

export const joinDraft = createDraftPresence()
