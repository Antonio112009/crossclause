// SPDX-License-Identifier: AGPL-3.0-only
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getAuthRuntime, hasConfirmedFactor, readSession } from "@/server/auth"

export async function pageIdentity() {
  const requestHeaders = await headers()
  try {
    const runtime = getAuthRuntime()
    const session = await readSession(runtime, requestHeaders)
    return { runtime, session }
  } catch {
    return null
  }
}

export async function workspaceIdentity() {
  const identity = await pageIdentity()
  if (!identity) return null
  if (!identity.session) redirect("/sign-in")
  if (!identity.session.user.twoFactorEnabled) redirect("/sign-in/second-factor")
  if (!hasConfirmedFactor(identity.session)) redirect("/sign-in")
  return { runtime: identity.runtime, actor: identity.session.user }
}
