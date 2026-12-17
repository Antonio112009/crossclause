// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { pageIdentity } from "@/app/_identity"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { accountEmail, accountName, accountPassword } from "@/server/credentials"
import { acceptProjectInvitation, registerProjectInvitee } from "@/server/project-invitations"

const unavailable = "This invitation could not be accepted. Check the email address or ask the owner for a new link."

export async function redeemInvitation(_previous: string | null, form: FormData) {
  const identity = await pageIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) return "Could not verify this invitation."

  const { applicationPool } = identity.runtime
  const token = form.get("token")
  if (identity.session) {
    if (!permitsAccountSession(identity.session)) return "Finish signing in before accepting the invitation."
    const project = await acceptProjectInvitation(applicationPool, token, identity.session.user.id).catch(() => null)
    if (!project) return unavailable
    redirect(`/workspace/${project.organisationId}/projects/${project.projectId}`)
  }

  const email = accountEmail(form.get("email"))
  const name = accountName(form.get("name"))
  const password = form.get("password")
  if (!email || !name) return "Enter your invited email and name."
  if (!accountPassword(password)) return "Use 10–128 characters with an uppercase letter, a lowercase letter, a digit and a symbol."
  const project = await registerProjectInvitee(applicationPool, token, { email, name, password }).catch(() => null)
  if (!project) return unavailable
  redirect("/sign-in")
}
