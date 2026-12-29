// SPDX-License-Identifier: AGPL-3.0-only
import { headers } from "next/headers"
import { cache } from "react"
import { notFound, redirect } from "next/navigation"
import { signInLocation } from "@/lib/contract-links"
import { getAuthRuntime, hasConfirmedFactor, readSession } from "@/server/auth"
import { organisationSessionAccess, permitsAccountSession } from "@/server/organisation-two-factor"
import { reportFailure } from "@/server/diagnostics"

export const pageIdentity = cache(async function pageIdentity() {
  const requestHeaders = await headers()
  try {
    const runtime = getAuthRuntime()
    const session = await readSession(runtime, requestHeaders)
    return { runtime, session }
  } catch (error) {
    reportFailure("authentication", error)
    return null
  }
})

export async function accountIdentity(destination?: string) {
  const identity = await pageIdentity()
  if (!identity) return null
  if (!identity.session || !permitsAccountSession(identity.session)) redirect(signInLocation("sign-in", destination))
  return { runtime: identity.runtime, actor: identity.session.user, session: identity.session,
    factorConfirmed: hasConfirmedFactor(identity.session) }
}

export async function workspaceIdentity(organisationId: string, destination = `/workspace/${organisationId}`) {
  const identity = await accountIdentity(destination)
  if (!identity) return null
  const access = await organisationSessionAccess(identity.runtime, identity.session, organisationId).catch(() => undefined)
  if (access === undefined) return null
  if (access === "unavailable") notFound()
  if (access === "second-factor") redirect(signInLocation("sign-in/second-factor", destination))
  return identity
}

export async function draftWriteIdentity(organisationId: string, actorId: string) {
  const identity = await pageIdentity()
  if (!identity) return { status: "retry" } as const
  if (!identity.session) return { status: "signed-out" } as const
  if ((await headers()).get("origin") !== identity.runtime.origin || identity.session.user.id !== actorId) {
    return { status: "unavailable" } as const
  }
  const access = await organisationSessionAccess(identity.runtime, identity.session, organisationId).catch(() => "retry" as const)
  if (access === "second-factor") return { status: "signed-out" } as const
  if (access === "retry") return { status: "retry" } as const
  if (access !== "allowed") return { status: "unavailable" } as const
  return { status: "allowed", runtime: identity.runtime } as const
}

export async function writableOrganisationIdentity(organisationId: string) {
  const identity = await pageIdentity()
  if (!identity?.session || (await headers()).get("origin") !== identity.runtime.origin) return null
  const access = await organisationSessionAccess(identity.runtime, identity.session, organisationId).catch(() => undefined)
  if (access !== "allowed") return null
  return { runtime: identity.runtime, actor: identity.session.user, factorConfirmed: hasConfirmedFactor(identity.session) }
}
