// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { pageIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { AcceptInvitationForm } from "./accept-form"

export const metadata: Metadata = { title: "Project invitation · Crossclause", referrer: "no-referrer" }

export default async function InvitePage() {
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  const session = identity.session

  return <IdentityShell actions={session && <SignOutButton />}>
    <section className="identity-card">
      <h1>Project invitation</h1>
      <AcceptInvitationForm signedInEmail={session?.user.email} factorRequired={session ? !permitsAccountSession(session) : false} />
    </section>
  </IdentityShell>
}
