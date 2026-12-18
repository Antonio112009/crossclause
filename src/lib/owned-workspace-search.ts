// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkspaceSearchHit } from "./workspace-search.ts"

export type OwnedSearchGroup = {
  organisationId: string
  name: string
  hits: WorkspaceSearchHit[]
}

export type OwnedSearchAccess = {
  originVersion: number
  sources: { id: string; version: number }[]
}

export type OwnedSearchState = {
  groups?: OwnedSearchGroup[]
  access?: OwnedSearchAccess
  issue?: "invalidQuery" | "invalidSelection" | "unavailable"
  omitted?: boolean
}
