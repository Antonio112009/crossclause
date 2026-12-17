// SPDX-License-Identifier: AGPL-3.0-only
import { redirect } from "next/navigation"
import { SignInForm, SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"

export default async function SignInPage() {
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (identity.session) {
    if (!identity.session.user.twoFactorEnabled) redirect("/sign-in/second-factor")
    if (hasConfirmedFactor(identity.session)) redirect("/workspace")
    return <IdentityShell actions={<SignOutButton />}>
      <section className="identity-card">
        <h1>Verify a new session</h1>
        <p>Sign out and sign in again to verify this session with your second factor.</p>
      </section>
    </IdentityShell>
  }
  return <IdentityShell><SignInForm /></IdentityShell>
}
