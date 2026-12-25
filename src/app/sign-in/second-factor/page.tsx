// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { redirect } from "next/navigation"
import { SetupSecondFactor } from "@/components/identity-forms"
import { EntryShell, IdentityUnavailable } from "@/components/identity-shell"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { workspaceContinuation, signInLocation } from "@/lib/contract-links"

export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const destination = workspaceContinuation((await searchParams).next)
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  if (!identity.session) redirect(signInLocation("sign-in", destination))
  if (identity.session.user.twoFactorEnabled) redirect(
    hasConfirmedFactor(identity.session) ? destination ?? "/workspace" : signInLocation("sign-in", destination),
  )
  const t = await getTranslations("organisationSecurity")
  return <EntryShell>
    <SetupSecondFactor destination={destination}
      later={<Link className={cn(buttonVariants({ variant: "outline" }))} href="/workspace">{t("later")}</Link>} />
  </EntryShell>
}
