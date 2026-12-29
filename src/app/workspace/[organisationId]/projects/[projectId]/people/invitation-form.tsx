// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useFormatter, useTranslations } from "next-intl"
import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { inviteToProject, removeProjectAccess, revokeInvitation } from "./actions"

export function ProjectInvitationForm({ organisationId, projectId, requestId, pendingIds }: {
  organisationId: string; projectId: string; requestId: string; pendingIds: string[]
}) {
  const t = useTranslations("projectPeople")
  const format = useFormatter()
  const [state, submit, pending] = useActionState(inviteToProject.bind(null, organisationId, projectId), { requestId })
  const [email, setEmail] = useState("")
  const [role, setRole] = useState("reader")
  const [copied, setCopied] = useState<string>()
  const invitation = state.invitation && pendingIds.includes(state.invitation.id) ? state.invitation : undefined

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(link)
    } catch {
      document.getElementById("invitation-link")?.focus()
    }
  }

  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <label className="identity-input">{t("email")}
        <input type="email" name="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} />
      </label>
      <label className="identity-input">{t("role")}
        <select name="role" value={role} onChange={event => setRole(event.target.value)}>
          <option value="reader">{t("roleOptions.reader")}</option>
          <option value="reviewer">{t("roleOptions.reviewer")}</option>
          <option value="editor">{t("roleOptions.editor")}</option>
        </select>
      </label>
      <Button type="submit">{t(pending ? "creating" : "create")}</Button>
    </fieldset>
    {state.message && <p className="identity-error" role="alert">{state.message}</p>}
    {invitation && <div className="invitation-result">
      <label className="identity-input" htmlFor="invitation-link">{t("invitationFor", { email: invitation.email })}</label>
      <div className="project-form-row">
        <input id="invitation-link" value={invitation.link} readOnly onFocus={event => event.target.select()} />
        <Button type="button" variant="outline" onClick={() => copy(invitation.link)}>{t("copyLink")}</Button>
      </div>
      <p role="status">{t(copied === invitation.link ? "linkCopied" : "sharePrivately")}
        {" "}{t("expiresSentence", { time: t("utcTime", {
          time: format.dateTime(new Date(invitation.expiresAt), { dateStyle: "medium", timeStyle: "short" }),
        }) })}</p>
    </div>}
  </form>
}

export function RevokeInvitationButton({ organisationId, projectId, id }: {
  organisationId: string; projectId: string; id: string
}) {
  const t = useTranslations("projectPeople")
  const [error, submit, pending] = useActionState(revokeInvitation.bind(null, organisationId, projectId, id), null)
  return <form action={submit}>
    <Button type="submit" variant="outline" disabled={pending}>{t(pending ? "revoking" : "revoke")}</Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}

export function RemoveProjectAccessButton({ organisationId, projectId, id, name, version }: {
  organisationId: string; projectId: string; id: string; name: string; version: string
}) {
  const t = useTranslations("projectPeople")
  const [error, submit, pending] = useActionState(removeProjectAccess.bind(null, organisationId, projectId, id, version), null)
  return <form action={submit}>
    <Button type="submit" variant="outline" aria-label={t("removeFor", { name })} disabled={pending}>
      {t(pending ? "removing" : "remove")}
    </Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}
