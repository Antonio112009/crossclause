// SPDX-License-Identifier: AGPL-3.0-only
import { headers } from "next/headers"
import { cache } from "react"
import { redirect } from "next/navigation"
import { signInLocation } from "@/lib/contract-links"
import { getAuthRuntime, hasConfirmedFactor, readSession } from "@/server/auth"

export const pageIdentity = cache(async function pageIdentity() {
  const requestHeaders = await headers()
  try {
    const runtime = getAuthRuntime()
    const session = await readSession(runtime, requestHeaders)
    return { runtime, session }
  } catch {
    return null
  }
})

export async function workspaceIdentity(destination?: string) {
  const identity = await pageIdentity()
  if (!identity) return null
  if (!identity.session) redirect(signInLocation("sign-in", destination))
  if (!identity.session.user.twoFactorEnabled) redirect(signInLocation("sign-in/second-factor", destination))
  if (!hasConfirmedFactor(identity.session)) redirect(signInLocation("sign-in", destination))
  return { runtime: identity.runtime, actor: identity.session.user }
}
