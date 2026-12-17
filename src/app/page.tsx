// SPDX-License-Identifier: AGPL-3.0-only
import { redirect } from "next/navigation"
import { hasIdentitySettings } from "@/server/config"
import { ContractWorkspace } from "@/components/contract-workspace"

export const dynamic = "force-dynamic"

export default function Home() {
  if (hasIdentitySettings()) redirect("/workspace")
  return <ContractWorkspace />
}
