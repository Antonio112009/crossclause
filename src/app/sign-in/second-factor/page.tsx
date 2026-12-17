// SPDX-License-Identifier: AGPL-3.0-only
import { redirect } from "next/navigation"
import { SetupSecondFactor, SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { contractContinuation, signInLocation } from "@/lib/contract-links"

export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const destination = contractContinuation((await searchParams).next)
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (!identity.session) redirect(signInLocation("sign-in", destination))
  if (identity.session.user.twoFactorEnabled) redirect(
    hasConfirmedFactor(identity.session) ? destination ?? "/workspace" : signInLocation("sign-in", destination),
  )
  return <IdentityShell actions={<SignOutButton destination={signInLocation("sign-in", destination)} />}>
    <SetupSecondFactor destination={destination} />
  </IdentityShell>
}
