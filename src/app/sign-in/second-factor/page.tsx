// SPDX-License-Identifier: AGPL-3.0-only
import { redirect } from "next/navigation"
import { SetupSecondFactor, SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { pageIdentity } from "@/app/_identity"

export default async function SecondFactorPage() {
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (!identity.session) redirect("/sign-in")
  if (identity.session.user.twoFactorEnabled) redirect("/workspace")
  return <IdentityShell actions={<SignOutButton />}><SetupSecondFactor /></IdentityShell>
}
