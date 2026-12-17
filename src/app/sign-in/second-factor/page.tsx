// SPDX-License-Identifier: AGPL-3.0-only
import { redirect } from "next/navigation"
import { SetupSecondFactor, SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"

export default async function SecondFactorPage() {
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (!identity.session) redirect("/sign-in")
  if (identity.session.user.twoFactorEnabled) redirect(hasConfirmedFactor(identity.session) ? "/workspace" : "/sign-in")
  return <IdentityShell actions={<SignOutButton />}><SetupSecondFactor /></IdentityShell>
}
