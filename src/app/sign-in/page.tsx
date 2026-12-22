// SPDX-License-Identifier: AGPL-3.0-only
import { getTranslations } from "next-intl/server"
import { redirect } from "next/navigation"
import { SignInForm, SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { workspaceContinuation, signInLocation } from "@/lib/contract-links"

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const destination = workspaceContinuation((await searchParams).next)
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (identity.session) {
    if (!identity.session.user.twoFactorEnabled) redirect(signInLocation("sign-in/second-factor", destination))
    if (hasConfirmedFactor(identity.session)) redirect(destination ?? "/workspace")
    const t = await getTranslations("authentication")
    return <IdentityShell actions={<SignOutButton destination={signInLocation("sign-in", destination)} />}>
      <section className="identity-card">
        <h1>{t("newSession")}</h1>
        <p>{t("newSessionHelp")}</p>
      </section>
    </IdentityShell>
  }
  return <IdentityShell><SignInForm destination={destination} /></IdentityShell>
}
