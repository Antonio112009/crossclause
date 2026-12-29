// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { getTranslations } from "next-intl/server"
import { redirect } from "next/navigation"
import { pageIdentity } from "@/app/_identity"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { passwordMaxLength, passwordMinLength } from "@/lib/account-password"
import { accountEmail, accountName, accountPassword } from "@/server/credentials"
import { acceptProjectInvitation, registerProjectInvitee } from "@/server/project-invitations"

export async function redeemInvitation(_previous: string | null, form: FormData) {
  const t = await getTranslations("invitation.errors")
  const identity = await pageIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) return t("unverified")

  const { applicationPool } = identity.runtime
  const token = form.get("token")
  if (identity.session) {
    if (!permitsAccountSession(identity.session)) return t("factorRequired")
    const project = await acceptProjectInvitation(applicationPool, token, identity.session.user.id).catch(() => null)
    if (!project) return t("unavailable")
    redirect(`/workspace/${project.organisationId}/projects/${project.projectId}`)
  }

  const email = accountEmail(form.get("email"))
  const name = accountName(form.get("name"))
  const password = form.get("password")
  if (!email || !name) return t("details")
  if (!accountPassword(password)) return t("password", { min: passwordMinLength, max: passwordMaxLength })
  const project = await registerProjectInvitee(applicationPool, token, { email, name, password }).catch(() => null)
  if (!project) return t("unavailable")
  redirect("/sign-in")
}
