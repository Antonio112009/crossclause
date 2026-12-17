// SPDX-License-Identifier: AGPL-3.0-only
import { redirect } from "next/navigation"
import { SignInForm } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { pageIdentity } from "@/app/_identity"

export default async function SignInPage() {
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (identity.session) {
    redirect(identity.session.user.twoFactorEnabled ? "/workspace" : "/sign-in/second-factor")
  }
  return <IdentityShell><SignInForm /></IdentityShell>
}
