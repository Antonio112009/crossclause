// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { pageIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { AcceptInvitationForm } from "./accept-form"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invitation")
  return { title: `${t("title")} · Crossclause`, referrer: "no-referrer" }
}

export default async function InvitePage() {
  const identity = await pageIdentity()
  if (!identity) return <IdentityUnavailable />
  const session = identity.session
  const [t, { invitation, password }] = await Promise.all([getTranslations("invitation"), getMessages()])

  return <IdentityShell actions={session && <SignOutButton />}>
    <section className="identity-card">
      <h1>{t("title")}</h1>
      <NextIntlClientProvider messages={{ invitation, password }}>
        <AcceptInvitationForm signedInEmail={session?.user.email} factorRequired={session ? !permitsAccountSession(session) : false} />
      </NextIntlClientProvider>
    </section>
  </IdentityShell>
}
