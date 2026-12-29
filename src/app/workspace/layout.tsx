// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react"
import { SessionActivity } from "@/components/session-activity"

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <><SessionActivity />{children}</>
}
